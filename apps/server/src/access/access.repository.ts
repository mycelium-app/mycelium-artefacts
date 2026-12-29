import { Inject, Injectable } from '@nestjs/common'
import { sql } from 'kysely'

import type { Person, Reader } from '../auth/actor.js'
import { DB, type Db } from '../db/database.js'
import type { Access, AccessRequest, Level, Target } from './access.schemas.js'

const COLUMN = { artefact: 'artefactId', page: 'pageId', collection: 'collectionId' } as const
const TABLE = { artefact: 'artefacts', page: 'pages', collection: 'collections' } as const
const GRANT_KEY = ['artefactId', 'pageId', 'collectionId', 'groupId', 'chatId'] as const
const NO_TARGET = { artefactId: null, pageId: null, collectionId: null }

export function columnsOf(reader: Reader): { groupId: string | null; chatId: string | null } {
  return { groupId: null, chatId: null, [reader.kind === 'group' ? 'groupId' : 'chatId']: reader.id }
}

function readerOf(row: { groupId: string | null; chatId: string | null }): Reader {
  return row.groupId ? { kind: 'group', id: row.groupId } : { kind: 'chat', id: row.chatId ?? '' }
}

export type Source = {
  ownerId: string
  holder: Target
  followsCollection: boolean
  collectionId: string | null
}

@Injectable()
export class AccessRepository {
  constructor(@Inject(DB) private readonly db: Db) {}

  async isOwner(ownerId: string, target: Target): Promise<boolean> {
    const found = await this.db
      .selectFrom(TABLE[target.kind])
      .select('id')
      .where('id', '=', target.id)
      .where('ownerId', '=', ownerId)
      .executeTakeFirst()

    return found !== undefined
  }

  async ownerOf(target: Target): Promise<Person | undefined> {
    const owner = await this.db
      .selectFrom(TABLE[target.kind])
      .innerJoin('users', 'users.id', 'ownerId')
      .select(['users.id', 'users.name'])
      .where(`${TABLE[target.kind]}.id`, '=', target.id)
      .executeTakeFirst()

    return owner && { kind: 'person', ownerId: owner.id, name: owner.name }
  }

  async levelOf(ownerId: string, target: Target, reader: Reader): Promise<Level> {
    const found = await this.db
      .selectFrom(TABLE[target.kind])
      .select(sql<Level>`${sql.raw(`${target.kind}_level`)}(id, ${reader.id}::uuid)`.as('level'))
      .where('id', '=', target.id)
      .where('ownerId', '=', ownerId)
      .executeTakeFirst()

    return found?.level ?? 'none'
  }

  async sourceOf(ownerId: string, target: Target): Promise<Source | undefined> {
    if (target.kind === 'collection') {
      const owned = await this.isOwner(ownerId, target)

      return owned
        ? { ownerId, holder: target, followsCollection: false, collectionId: target.id }
        : undefined
    }

    if (target.kind === 'artefact') {
      const row = await this.db
        .selectFrom('artefacts')
        .select(['ownAccess', 'collectionId'])
        .where('id', '=', target.id)
        .where('ownerId', '=', ownerId)
        .executeTakeFirst()

      return (
        row && {
          ownerId,
          holder: row.ownAccess || !row.collectionId ? target : { kind: 'collection', id: row.collectionId },
          followsCollection: !row.ownAccess,
          collectionId: row.collectionId,
        }
      )
    }

    const row = await this.db
      .selectFrom('pages')
      .select(['ownAccess', 'collectionId', sql<string | null>`page_access_root(id)`.as('root')])
      .where('id', '=', target.id)
      .where('ownerId', '=', ownerId)
      .executeTakeFirst()

    return (
      row && {
        ownerId,
        holder: row.root ? { kind: 'page', id: row.root } : { kind: 'collection', id: row.collectionId },
        followsCollection: !row.ownAccess,
        collectionId: row.collectionId,
      }
    )
  }

  async levelsHeldBy(holder: Target): Promise<Access['readers']> {
    const rows = await this.db
      .selectFrom('grants')
      .leftJoin('groups', 'groups.id', 'grants.groupId')
      .leftJoin('chats', 'chats.id', 'grants.chatId')
      .select((select) => [
        'grants.groupId',
        'grants.chatId',
        'grants.level',
        select.fn.coalesce('groups.name', 'chats.name', select.val('')).as('name'),
      ])
      .where(COLUMN[holder.kind], '=', holder.id)
      .orderBy('groups.position')
      .orderBy('name')
      .execute()

    return rows.map((row) => ({ reader: readerOf(row), name: row.name, level: row.level }))
  }

  async hasChat(ownerId: string, id: string): Promise<boolean> {
    const found = await this.db
      .selectFrom('chats')
      .select('id')
      .where('id', '=', id)
      .where('ownerId', '=', ownerId)
      .executeTakeFirst()

    return found !== undefined
  }

  async setLevel(source: Source, target: Target, reader: Reader, level: Level): Promise<void> {
    await this.db.transaction().execute(async (transaction) => {
      if (target.kind !== 'collection' && source.followsCollection) {
        await new AccessRepository(transaction).keepOwnAccess(source, { kind: target.kind, id: target.id })
      }

      await transaction
        .insertInto('grants')
        .values({ ...NO_TARGET, [COLUMN[target.kind]]: target.id, ...columnsOf(reader), level })
        .onConflict((existing) => existing.columns([...GRANT_KEY]).doUpdateSet({ level }))
        .execute()
    })
  }

  async keepOwnAccess(
    source: Source,
    target: Target & { kind: 'artefact' | 'page' },
    highest: Level = 'edit',
  ): Promise<void> {
    await this.db
      .insertInto('grants')
      .columns([COLUMN[target.kind], 'groupId', 'chatId', 'level'])
      .expression(
        this.db
          .selectFrom('grants')
          .select([
            sql<string>`${target.id}::uuid`.as('target'),
            'groupId',
            'chatId',
            sql<Level>`least(level, ${highest}::access_level)`.as('level'),
          ])
          .where(COLUMN[source.holder.kind], '=', source.holder.id),
      )
      .execute()
    await this.db
      .updateTable(TABLE[target.kind])
      .set({ ownAccess: true })
      .where('id', '=', target.id)
      .execute()
  }

  async followCollection(target: Target & { kind: 'artefact' | 'page' }): Promise<void> {
    await this.db.transaction().execute(async (transaction) => {
      await transaction.deleteFrom('grants').where(COLUMN[target.kind], '=', target.id).execute()
      await transaction
        .updateTable(TABLE[target.kind])
        .set({ ownAccess: false })
        .where('id', '=', target.id)
        .execute()
    })
  }

  async createRequest(request: {
    ownerId: string
    target: Target
    reader: Reader
    level: Level
    reason: string
    requestedBy: string
    connectionId: string
  }): Promise<string> {
    const { target, reader, ...values } = request
    const saved = await this.db
      .insertInto('accessRequests')
      .values({ ...values, ...columnsOf(reader), ...NO_TARGET, [COLUMN[target.kind]]: target.id })
      .onConflict((existing) =>
        existing
          .columns([...GRANT_KEY])
          .where('state', '=', 'requested')
          .doUpdateSet({
            level: values.level,
            reason: values.reason,
            requestedBy: values.requestedBy,
            connectionId: values.connectionId,
          }),
      )
      .returning('id')
      .executeTakeFirstOrThrow()

    return saved.id
  }

  async listRequests(ownerId: string, filter: { id?: string; open?: true } = {}): Promise<AccessRequest[]> {
    const rows = await this.db
      .selectFrom('accessRequests as request')
      .leftJoin('artefacts', 'artefacts.id', 'request.artefactId')
      .leftJoin('pages', 'pages.id', 'request.pageId')
      .leftJoin('collections', 'collections.id', 'request.collectionId')
      .leftJoin('groups', 'groups.id', 'request.groupId')
      .leftJoin('chats', 'chats.id', 'request.chatId')
      .selectAll('request')
      .select((select) =>
        select.fn.coalesce('artefacts.title', 'pages.title', 'collections.name', select.val('')).as('title'),
      )
      .select((select) => select.fn.coalesce('groups.name', 'chats.name', select.val('')).as('readerName'))
      .where('request.ownerId', '=', ownerId)
      .$if(filter.id !== undefined, (query) => query.where('request.id', '=', filter.id ?? ''))
      .$if(filter.open === true, (query) => query.where('request.state', '=', 'requested'))
      .orderBy('request.createdAt')
      .execute()

    return rows.map((row) => ({
      id: row.id,
      target: {
        kind: row.artefactId ? 'artefact' : row.pageId ? 'page' : 'collection',
        id: row.artefactId ?? row.pageId ?? row.collectionId ?? '',
        title: row.title,
      },
      reader: readerOf(row),
      readerName: row.readerName,
      level: row.level,
      reason: row.reason,
      requestedBy: row.requestedBy,
      state: row.state,
      createdAt: row.createdAt,
    }))
  }

  async decideRequest(id: string, granted: Level | null, now: Date): Promise<boolean> {
    const decided = await this.db
      .updateTable('accessRequests')
      .set({ state: granted ? 'accepted' : 'declined', grantedLevel: granted, decidedAt: now })
      .where('id', '=', id)
      .where('state', '=', 'requested')
      .executeTakeFirst()

    return decided.numUpdatedRows > 0n
  }
}
