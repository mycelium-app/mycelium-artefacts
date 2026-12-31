import { Inject, Injectable } from '@nestjs/common'
import { type Insertable, type Selectable, sql } from 'kysely'

import { AccessRepository, columnsOf } from '../access/access.repository.js'
import type { Reader } from '../auth/actor.js'
import { DB, type Db } from '../db/database.js'
import type { Database } from '../db/schema.js'
import type { Artefact, ArtefactVersion, DataEntry } from './artefacts.schemas.js'

export type StoredVersion = Omit<Insertable<Database['artefactVersions']>, 'artefactId' | 'version'>
export type SavedContent = { version: StoredVersion; artboards: string[]; text: string }
type VersionRow = Selectable<Database['artefactVersions']>

@Injectable()
export class ArtefactsRepository {
  constructor(@Inject(DB) private readonly db: Db) {}

  async create(
    artefact: Insertable<Database['artefacts']>,
    content: SavedContent,
    maker: Reader | null,
  ): Promise<string> {
    return this.db.transaction().execute(async (transaction) => {
      const { id } = await transaction
        .insertInto('artefacts')
        .values(artefact)
        .returning('id')
        .executeTakeFirstOrThrow()

      await new ArtefactsRepository(transaction).saveContent(id, 1, content)

      if (maker) {
        await transaction
          .insertInto('grants')
          .values({ artefactId: id, pageId: null, collectionId: null, ...columnsOf(maker), level: 'edit' })
          .execute()
      }

      return id
    })
  }

  list(ownerId: string, filter: { id?: string; readerId?: string } = {}): Promise<Artefact[]> {
    return this.db
      .selectFrom('artefacts as artefact')
      .innerJoin('artefactVersions as latest', (join) =>
        join
          .onRef('latest.artefactId', '=', 'artefact.id')
          .onRef('latest.version', '=', 'artefact.latestVersion'),
      )
      .leftJoin('addresses', 'addresses.artefactId', 'artefact.id')
      .select([
        'artefact.id',
        'artefact.kind',
        'artefact.title',
        'artefact.latestVersion',
        'latest.mediaType',
        'latest.size',
        'artefact.collectionId',
        'artefact.designSystemId',
        'artefact.versionsToKeep',
        'addresses.name as address',
        'artefact.chatId',
        'artefact.authorKind as createdByKind',
        'artefact.authorName as createdByName',
        'latest.authorKind as editedByKind',
        'latest.authorName as editedByName',
        'artefact.createdAt',
        'artefact.updatedAt',
        sql<boolean>`not artefact.own_access`.as('followsCollection'),
        sql<boolean>`coalesce(addresses.public, false)`.as('isPublic'),
        sql<boolean>`exists (select from stars where artefact_id = artefact.id and user_id = artefact.owner_id)`.as(
          'isStarred',
        ),
        sql<boolean>`latest.thumbnail_sha256 is not null`.as('hasThumbnail'),
        sql<string[]>`array(
          select held.group_id from grants held
          where held.level <> 'none' and held.group_id is not null and case when artefact.own_access
            then held.artefact_id = artefact.id else held.collection_id = artefact.collection_id end
          order by held.group_id
        )`.as('groupIds'),
      ])
      .where('artefact.ownerId', '=', ownerId)
      .$if(filter.id !== undefined, (query) => query.where('artefact.id', '=', filter.id ?? ''))
      .$if(filter.readerId !== undefined, (query) =>
        query.where(sql<boolean>`artefact_level(artefact.id, ${filter.readerId}::uuid) <> 'none'`),
      )
      .orderBy('artefact.updatedAt', 'desc')
      .orderBy('artefact.id')
      .execute()
  }

  async find(ownerId: string, id: string): Promise<Artefact | undefined> {
    const [found] = await this.list(ownerId, { id })

    return found
  }

  listVersions(id: string): Promise<ArtefactVersion[]> {
    return this.db
      .selectFrom('artefactVersions')
      .select(['version', 'mediaType', 'size', 'note', 'authorKind', 'authorName', 'createdAt'])
      .where('artefactId', '=', id)
      .orderBy('version', 'desc')
      .execute()
  }

  findVersion(id: string, version: number): Promise<VersionRow | undefined> {
    return this.db
      .selectFrom('artefactVersions')
      .selectAll()
      .where('artefactId', '=', id)
      .where('version', '=', version)
      .executeTakeFirst()
  }

  async setThumbnail(id: string, version: number, sha256: string): Promise<void> {
    await this.db
      .updateTable('artefactVersions')
      .set({ thumbnailSha256: sha256 })
      .where('artefactId', '=', id)
      .where('version', '=', version)
      .execute()
  }

  async addRender(id: string, version: number, artboard: string, sha256: string): Promise<void> {
    await this.db
      .insertInto('artboardRenders')
      .values({ artefactId: id, version, artboard, sha256 })
      .onConflict((existing) => existing.doNothing())
      .execute()
  }

  async findRender(id: string, version: number, artboard: string): Promise<string | undefined> {
    const found = await this.db
      .selectFrom('artboardRenders')
      .select('sha256')
      .where('artefactId', '=', id)
      .where('version', '=', version)
      .where('artboard', '=', artboard)
      .executeTakeFirst()

    return found?.sha256
  }

  async listArtboards(id: string): Promise<Set<string>> {
    const rows = await this.db
      .selectFrom('artefactArtboards')
      .select('sha256')
      .where('artefactId', '=', id)
      .execute()

    return new Set(rows.map((row) => row.sha256))
  }

  async update(
    id: string,
    change: { title?: string | undefined; designSystemId?: string | null | undefined; updatedAt: Date },
  ): Promise<void> {
    await this.db.updateTable('artefacts').set(change).where('id', '=', id).execute()
  }

  async move(ownerId: string, id: string, collectionId: string | null): Promise<void> {
    await this.db.transaction().execute(async (transaction) => {
      const access = new AccessRepository(transaction)
      const target = { kind: 'artefact', id } as const
      const source = await access.sourceOf(ownerId, target)

      if (source?.followsCollection && !collectionId) {
        await access.keepOwnAccess(source, target)
      }

      await transaction.updateTable('artefacts').set({ collectionId }).where('id', '=', id).execute()
    })
  }

  async addVersion(id: string, latest: number, content: SavedContent, now: Date): Promise<boolean> {
    return this.db.transaction().execute(async (transaction) => {
      const updated = await transaction
        .updateTable('artefacts')
        .set({ latestVersion: latest + 1, updatedAt: now })
        .where('id', '=', id)
        .where('latestVersion', '=', latest)
        .executeTakeFirst()

      if (updated.numUpdatedRows === 0n) {
        return false
      }

      await new ArtefactsRepository(transaction).saveContent(id, latest + 1, content)

      return true
    })
  }

  async delete(id: string): Promise<void> {
    await this.db.deleteFrom('artefacts').where('id', '=', id).execute()
  }

  async linkArtboards(artefactId: string, artboards: string[]): Promise<void> {
    await this.db.transaction().execute(async (transaction) => {
      await transaction
        .selectFrom('artefacts')
        .select('id')
        .where('id', '=', artefactId)
        .forShare()
        .executeTakeFirst()
      await new ArtefactsRepository(transaction).addArtboards(artefactId, artboards)
    })
  }

  async putData(artefactId: string, key: string, value: string, now: Date): Promise<DataEntry> {
    return this.db
      .insertInto('artefactData')
      .values({ artefactId, key, value, updatedAt: now })
      .onConflict((existing) =>
        existing.columns(['artefactId', 'key']).doUpdateSet({ value, updatedAt: now }),
      )
      .returning(['key', 'value', 'updatedAt'])
      .executeTakeFirstOrThrow()
  }

  listData(artefactId: string): Promise<DataEntry[]> {
    return this.db
      .selectFrom('artefactData')
      .select(['key', 'value', 'updatedAt'])
      .where('artefactId', '=', artefactId)
      .orderBy('key')
      .execute()
  }

  dataUsedBeside(artefactId: string, key: string): Promise<{ keys: number; bytes: number }> {
    return this.db
      .selectFrom('artefactData')
      .select((select) => [
        select.fn.countAll<number>().as('keys'),
        sql<number>`coalesce(sum(octet_length(value::text)), 0)::bigint`.as('bytes'),
      ])
      .where('artefactId', '=', artefactId)
      .where('key', '<>', key)
      .executeTakeFirstOrThrow()
  }

  private async addArtboards(artefactId: string, artboards: string[]): Promise<void> {
    if (artboards.length > 0) {
      await this.db
        .insertInto('artefactArtboards')
        .values(artboards.map((sha256) => ({ artefactId, sha256 })))
        .onConflict((existing) => existing.doNothing())
        .execute()
    }
  }

  private async saveContent(artefactId: string, version: number, content: SavedContent): Promise<void> {
    await this.db
      .insertInto('artefactVersions')
      .values({ ...content.version, artefactId, version })
      .execute()
    await this.addArtboards(artefactId, content.artboards)
    await this.db
      .insertInto('artefactTexts')
      .values({ artefactId, version, body: content.text })
      .onConflict((existing) => existing.column('artefactId').doUpdateSet({ version, body: content.text }))
      .execute()
  }
}
