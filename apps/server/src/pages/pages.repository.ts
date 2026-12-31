import { Inject, Injectable } from '@nestjs/common'
import { sql } from 'kysely'

import { AccessRepository } from '../access/access.repository.js'
import { placed } from '../common/order.js'
import { conflict, notFound } from '../common/problem.js'
import { PAGE_VERSION_MINUTES } from '../constants.js'
import { DB, type Db } from '../db/database.js'
import type { AuthorKind } from '../db/schema.js'
import type { PagePlace, PageSummary, PageVersion } from './pages.schemas.js'

export type Author = { authorKind: AuthorKind; authorName: string }
export type PageContent = { title?: string | undefined; body?: string; document?: Buffer }
export type StoredPage = { ownerId: string; title: string; body: string; document: Buffer | null }

const keptInMycelium = sql<boolean>`(collections.builtin is not null and not (
  select keeps_instructions from users where users.id = collections.owner_id
))`

@Injectable()
export class PagesRepository {
  constructor(@Inject(DB) private readonly db: Db) {}

  async create(
    page: {
      ownerId: string
      collectionId: string
      parentId: string | null
      title: string
      body: string
      document: Buffer
      layer?: string
    },
    { authorKind, authorName }: Author,
    now: Date,
  ): Promise<string> {
    return this.db.transaction().execute(async (transaction) => {
      const { id } = await transaction
        .insertInto('pages')
        .values((values) => ({
          ...page,
          position: values
            .selectFrom('pages')
            .select((select) =>
              select.fn.coalesce(select(select.fn.max('position'), '+', 1), select.lit(0)).as('next'),
            )
            .where('collectionId', '=', page.collectionId)
            .where('parentId', 'is not distinct from', page.parentId),
          editedByKind: authorKind,
          editedByName: authorName,
          editedAt: now,
          createdAt: now,
        }))
        .returning('id')
        .executeTakeFirstOrThrow()

      await transaction
        .insertInto('pageVersions')
        .values({
          pageId: id,
          version: 1,
          title: page.title,
          body: page.body,
          authorKind,
          authorName,
          createdAt: now,
          updatedAt: now,
        })
        .execute()
      await new PagesRepository(transaction).keepRoleForApproval(page.ownerId, id)

      return id
    })
  }

  list(ownerId: string, filter: { id?: string; readerId?: string } = {}): Promise<PageSummary[]> {
    return this.db
      .selectFrom('pages as page')
      .innerJoin('collections', 'collections.id', 'page.collectionId')
      .leftJoin('addresses', 'addresses.pageId', 'page.id')
      .select([
        'page.id',
        'page.collectionId',
        'page.parentId',
        'page.title',
        'page.position',
        'page.version',
        'page.versionsToKeep',
        'addresses.name as address',
        'page.editedByKind',
        'page.editedByName',
        'page.editedAt',
        'page.createdAt',
        sql<boolean>`not page.own_access`.as('followsCollection'),
        keptInMycelium.as('isReadOnly'),
        sql<boolean>`page.layer is not null`.as('isInstructions'),
        sql<boolean>`coalesce(addresses.public, false)`.as('isPublic'),
        sql<boolean>`exists (select from stars where page_id = page.id and user_id = page.owner_id)`.as(
          'isStarred',
        ),
      ])
      .where('page.ownerId', '=', ownerId)
      .$if(filter.id !== undefined, (query) => query.where('page.id', '=', filter.id ?? ''))
      .$if(filter.readerId !== undefined, (query) =>
        query.where(sql<boolean>`page_level(page.id, ${filter.readerId}::uuid) <> 'none'`),
      )
      .orderBy('page.position')
      .orderBy('page.createdAt')
      .execute()
  }

  async existing(ids: string[]): Promise<Set<string>> {
    const rows = await this.db
      .selectFrom('pages')
      .select('id')
      .where('id', '=', sql<string>`any(${ids}::uuid[])`)
      .execute()

    return new Set(rows.map((row) => row.id))
  }

  async isCollectionReadOnly(ownerId: string, collectionId: string): Promise<boolean> {
    const found = await this.db
      .selectFrom('collections')
      .select(keptInMycelium.as('isReadOnly'))
      .where('id', '=', collectionId)
      .where('ownerId', '=', ownerId)
      .executeTakeFirst()

    return Boolean(found?.isReadOnly)
  }

  stored(id: string): Promise<StoredPage | undefined> {
    return this.db
      .selectFrom('pages')
      .select(['ownerId', 'title', 'body', 'document'])
      .where('id', '=', id)
      .executeTakeFirst()
  }

  listVersions(id: string): Promise<PageVersion[]> {
    return this.db
      .selectFrom('pageVersions')
      .select(['version', 'title', 'authorKind', 'authorName', 'createdAt', 'updatedAt'])
      .where('pageId', '=', id)
      .orderBy('version', 'desc')
      .execute()
  }

  findVersion(id: string, version: number): Promise<{ title: string; body: string } | undefined> {
    return this.db
      .selectFrom('pageVersions')
      .select(['title', 'body'])
      .where('pageId', '=', id)
      .where('version', '=', version)
      .executeTakeFirst()
  }

  async seal(id: string, version: number): Promise<void> {
    await this.db
      .updateTable('pageVersions')
      .set({ sealed: true })
      .where('pageId', '=', id)
      .where('version', '=', version)
      .execute()
  }

  async save(id: string, content: PageContent, { authorKind, authorName }: Author, now: Date): Promise<void> {
    await this.db.transaction().execute(async (transaction) => {
      const page = await transaction
        .selectFrom('pages')
        .innerJoin('pageVersions as latest', (join) =>
          join.onRef('latest.pageId', '=', 'pages.id').onRef('latest.version', '=', 'pages.version'),
        )
        .select([
          'pages.title',
          'pages.body',
          'pages.version',
          'latest.sealed',
          'latest.authorKind',
          'latest.authorName',
          'latest.createdAt',
        ])
        .where('pages.id', '=', id)
        .forUpdate('pages')
        .executeTakeFirst()

      if (!page) {
        return
      }

      const title = content.title ?? page.title
      const body = content.body ?? page.body
      const document = content.document ? { document: content.document } : {}

      if (title === page.title && body === page.body) {
        await transaction
          .updateTable('pages')
          .set({ title, ...document })
          .where('id', '=', id)
          .execute()

        return
      }

      const isSameEdit =
        !page.sealed &&
        page.authorKind === authorKind &&
        page.authorName === authorName &&
        now.getTime() - page.createdAt.getTime() < PAGE_VERSION_MINUTES * 60_000
      const version = isSameEdit ? page.version : page.version + 1

      await transaction
        .insertInto('pageVersions')
        .values({ pageId: id, version, title, body, authorKind, authorName, createdAt: now, updatedAt: now })
        .onConflict((existing) =>
          existing.columns(['pageId', 'version']).doUpdateSet({ title, body, updatedAt: now }),
        )
        .execute()
      await transaction
        .updateTable('pages')
        .set({
          ...document,
          title,
          body,
          version,
          editedByKind: authorKind,
          editedByName: authorName,
          editedAt: now,
        })
        .where('id', '=', id)
        .execute()
    })
  }

  async move(ownerId: string, id: string, place: PagePlace): Promise<void> {
    await this.db.transaction().execute(async (transaction) => {
      await transaction
        .selectFrom('collections')
        .select('id')
        .where('ownerId', '=', ownerId)
        .orderBy('id')
        .forUpdate()
        .execute()

      const inside = await sql<{ id: string }>`with recursive inside as (
          select id from pages where id = ${id}
          union all
          select below.id from pages below join inside on below.parent_id = inside.id
        ) select id from inside`.execute(transaction)
      const ids = inside.rows.map((row) => row.id)

      if (place.parentId) {
        if (ids.includes(place.parentId)) {
          throw conflict('page_inside_itself', 'A page cannot be moved into itself or a page inside it.')
        }

        const parent = await transaction
          .selectFrom('pages')
          .select('id')
          .where('id', '=', place.parentId)
          .where('collectionId', '=', place.collectionId)
          .executeTakeFirst()

        if (!parent) {
          throw notFound('The page to move this one into')
        }
      }

      await transaction
        .updateTable('pages')
        .set({ collectionId: place.collectionId })
        .where('id', 'in', ids)
        .execute()
      await transaction.updateTable('pages').set({ parentId: place.parentId }).where('id', '=', id).execute()
      await new PagesRepository(transaction).keepRoleForApproval(ownerId, id)

      const beside = await transaction
        .selectFrom('pages')
        .select('id')
        .where('collectionId', '=', place.collectionId)
        .where('parentId', 'is not distinct from', place.parentId)
        .orderBy('position')
        .orderBy('createdAt')
        .execute()
      const order = placed(
        beside.map((row) => row.id),
        id,
        place.position,
      )

      await sql`update pages set position = place.ordinality - 1
        from unnest(${order}::uuid[]) with ordinality as place (id) where pages.id = place.id`.execute(
        transaction,
      )
    })
  }

  async delete(id: string): Promise<void> {
    await this.db.deleteFrom('pages').where('id', '=', id).execute()
  }

  private async keepRoleForApproval(ownerId: string, id: string): Promise<void> {
    const role = await this.db
      .selectFrom('pages')
      .innerJoin('collections', 'collections.id', 'pages.collectionId')
      .select('pages.id')
      .where('pages.id', '=', id)
      .where('pages.parentId', 'is not', null)
      .where('collections.builtin', '=', 'swarm')
      .executeTakeFirst()

    if (!role) {
      return
    }

    const access = new AccessRepository(this.db)
    const target = { kind: 'page', id } as const
    const source = await access.sourceOf(ownerId, target)

    if (source?.followsCollection) {
      await access.keepOwnAccess(source, target, 'suggest')
    }
  }
}
