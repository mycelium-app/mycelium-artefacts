import { Inject, Injectable } from '@nestjs/common'
import { type Insertable, type Selectable, sql } from 'kysely'

import { columnsOf } from '../access/access.repository.js'
import type { Level } from '../access/access.schemas.js'
import type { Reader } from '../auth/actor.js'
import { DB, type Db } from '../db/database.js'
import type { Database } from '../db/schema.js'

export type ItemKind = 'group' | 'collection' | 'page' | 'artefact'
export type Grant = { reader: Reader; level: Level }
export type ImportedItem = Selectable<Database['importedItems']>
type Row<Table extends keyof Database, Left extends string = never> = Omit<Insertable<Database[Table]>, Left>

export type ArtefactToSave = {
  row: Row<'artefacts'> & { id: string; ownerId: string }
  versions: Row<'artefactVersions', 'artefactId'>[]
  artboards: string[]
  text: string
  comments: Row<'comments', 'artefactId' | 'pageId'>[]
  data: Row<'artefactData', 'artefactId'>[]
  grants: Grant[]
  address: { name: string; public: boolean } | null
}

export type SavedArtefact = {
  kind: string
  title: string
  latestVersion: number
  createdAt: Date
  updatedAt: Date
  versions: { version: number; createdAt: Date }[]
  comments: { id: string; resolved: boolean }[]
  data: { key: string; updatedAt: Date }[]
}

export type PageToSave = {
  row: Row<'pages'> & { id: string; ownerId: string }
  versions: Row<'pageVersions', 'pageId'>[]
  grants: Grant[]
}

const NO_TARGET = { artefactId: null, pageId: null, collectionId: null }

const grantsOf = (column: string) => sql`(
  select jsonb_agg(jsonb_build_array(group_id, chat_id, level) order by group_id, chat_id)
  from grants where ${sql.ref(column)} = item.id
)`
const addressOf = (column: string) => sql`(
  select jsonb_build_array(name, public) from addresses where ${sql.ref(column)} = item.id
)`

const STATE = {
  collection: sql`select jsonb_build_array(name, description, icon, colour,
    ${grantsOf('collection_id')}, ${addressOf('collection_id')}) from collections item`,
  page: sql`select jsonb_build_array(title, body, collection_id, parent_id, own_access,
    ${grantsOf('page_id')}, ${addressOf('page_id')}) from pages item`,
  artefact: sql`select jsonb_build_array(title, design_system_id, collection_id, own_access,
    ${grantsOf('artefact_id')}, ${addressOf('artefact_id')},
    (select jsonb_agg(sha256 order by version) from artefact_versions where artefact_id = item.id),
    (select jsonb_agg(jsonb_build_array(id, body, resolved) order by id) from comments where artefact_id = item.id),
    (select jsonb_agg(jsonb_build_array(key, value) order by key) from artefact_data where artefact_id = item.id)
  ) from artefacts item`,
}

@Injectable()
export class ImportsRepository {
  constructor(@Inject(DB) private readonly db: Db) {}

  async items(ownerId: string): Promise<Map<string, ImportedItem>> {
    const rows = await this.db
      .selectFrom('importedItems')
      .selectAll()
      .where('ownerId', '=', ownerId)
      .execute()

    return new Map(rows.map((row) => [`${row.kind}:${row.sourceId}`, row]))
  }

  async record(item: {
    ownerId: string
    kind: ItemKind
    sourceId: string
    localId: string
    sourceHash: string
  }): Promise<void> {
    const localHash = item.kind === 'group' ? '' : ((await this.stateOf(item.kind, item.localId)) ?? '')
    const values = { localId: item.localId, sourceHash: item.sourceHash, localHash }

    await this.db
      .insertInto('importedItems')
      .values({ ...item, localHash })
      .onConflict((existing) => existing.columns(['ownerId', 'kind', 'sourceId']).doUpdateSet(values))
      .execute()
  }

  async stateOf(kind: Exclude<ItemKind, 'group'>, id: string): Promise<string | undefined> {
    const { rows } = await sql<{ state: string }>`
      select md5((${STATE[kind]} where item.id = ${id})::text) as state
    `.execute(this.db)

    return rows[0]?.state ?? undefined
  }

  async builtin(ownerId: string, builtin: 'instructions' | 'swarm'): Promise<string | undefined> {
    const found = await this.db
      .selectFrom('collections')
      .select('id')
      .where('ownerId', '=', ownerId)
      .where('builtin', '=', builtin)
      .executeTakeFirst()

    return found?.id
  }

  async deleteSameLayer(ownerId: string, layer: string, body: string): Promise<void> {
    await this.db
      .deleteFrom('pages')
      .where('ownerId', '=', ownerId)
      .where('layer', '=', layer)
      .where('body', 'in', ['', body])
      .execute()
  }

  async isAddressFree(name: string, artefactId: string): Promise<boolean> {
    const found = await this.db
      .selectFrom('addresses')
      .select('artefactId')
      .where('name', '=', name)
      .executeTakeFirst()

    return found === undefined || found.artefactId === artefactId
  }

  async saveCollection(
    row: Row<'collections'> & { id: string; ownerId: string },
    grants: Grant[],
  ): Promise<void> {
    await this.db.transaction().execute(async (transaction) => {
      await transaction
        .insertInto('collections')
        .values(row)
        .onConflict((existing) => existing.column('id').doUpdateSet({ name: row.name }))
        .execute()
      await new ImportsRepository(transaction).replaceGrants({ collectionId: row.id }, grants)
    })
  }

  async grantFirst(collectionId: string, grants: Grant[]): Promise<void> {
    const held = await this.db
      .selectFrom('grants')
      .select('level')
      .where('collectionId', '=', collectionId)
      .executeTakeFirst()

    if (!held) {
      await this.replaceGrants({ collectionId }, grants)
    }
  }

  async savePage({ row, versions, grants }: PageToSave): Promise<void> {
    await this.db.transaction().execute(async (transaction) => {
      await transaction.insertInto('pages').values(row).execute()
      await transaction
        .insertInto('pageVersions')
        .values(versions.map((version) => ({ ...version, pageId: row.id })))
        .execute()
      await new ImportsRepository(transaction).replaceGrants({ pageId: row.id }, grants)
    })
  }

  async movePage(row: PageToSave['row'], grants: Grant[]): Promise<void> {
    const { id, collectionId, parentId, position, ownAccess, editedAt } = row

    await this.db.transaction().execute(async (transaction) => {
      await transaction
        .updateTable('pages')
        .set({ collectionId, parentId, position: position ?? 0, ownAccess: ownAccess ?? false })
        .$if(editedAt !== undefined, (query) => query.set({ editedAt: editedAt ?? new Date() }))
        .where('id', '=', id)
        .execute()
      await new ImportsRepository(transaction).replaceGrants({ pageId: id }, grants)
    })
  }

  async artefact(ownerId: string, id: string): Promise<SavedArtefact | undefined> {
    const found = await this.db
      .selectFrom('artefacts')
      .select(['kind', 'title', 'latestVersion', 'createdAt', 'updatedAt'])
      .where('id', '=', id)
      .where('ownerId', '=', ownerId)
      .executeTakeFirst()

    if (!found) {
      return undefined
    }

    const versions = await this.db
      .selectFrom('artefactVersions')
      .select(['version', 'createdAt'])
      .where('artefactId', '=', id)
      .execute()
    const comments = await this.db
      .selectFrom('comments')
      .select(['id', 'resolved'])
      .where('artefactId', '=', id)
      .execute()
    const data = await this.db
      .selectFrom('artefactData')
      .select(['key', 'updatedAt'])
      .where('artefactId', '=', id)
      .execute()

    return { ...found, versions, comments, data }
  }

  async saveArtefact(artefact: ArtefactToSave): Promise<void> {
    const { row, versions, artboards, text, comments, data, grants, address } = artefact
    const artefactId = row.id

    await this.db.transaction().execute(async (transaction) => {
      const { id: _, ownerId: __, ...changed } = row
      await transaction
        .insertInto('artefacts')
        .values(row)
        .onConflict((existing) => existing.column('id').doUpdateSet(changed))
        .execute()

      for (const table of [
        'artefactVersions',
        'artefactArtboards',
        'artboardRenders',
        'artefactData',
        'comments',
        'addresses',
      ] as const) {
        await transaction.deleteFrom(table).where('artefactId', '=', artefactId).execute()
      }

      await transaction
        .insertInto('artefactVersions')
        .values(versions.map((version) => ({ ...version, artefactId })))
        .execute()
      await transaction
        .insertInto('artefactTexts')
        .values({ artefactId, version: row.latestVersion ?? 1, body: text })
        .onConflict((existing) =>
          existing.column('artefactId').doUpdateSet({ version: row.latestVersion ?? 1, body: text }),
        )
        .execute()

      if (address) {
        await transaction
          .insertInto('addresses')
          .values({ ...NO_TARGET, artefactId, ...address })
          .execute()
      }

      if (artboards.length > 0) {
        await transaction
          .insertInto('artefactArtboards')
          .values(artboards.map((sha256) => ({ artefactId, sha256 })))
          .execute()
      }

      if (comments.length > 0) {
        await transaction
          .insertInto('comments')
          .values(comments.map((comment) => ({ ...comment, artefactId, pageId: null })))
          .execute()
      }

      if (data.length > 0) {
        await transaction
          .insertInto('artefactData')
          .values(data.map((entry) => ({ ...entry, artefactId })))
          .execute()
      }

      await new ImportsRepository(transaction).replaceGrants({ artefactId }, grants)
    })
  }

  private async replaceGrants(
    target: { artefactId: string } | { pageId: string } | { collectionId: string },
    grants: Grant[],
  ): Promise<void> {
    const [[column, id] = ['artefactId', '']] = Object.entries(target)

    await this.db
      .deleteFrom('grants')
      .where(column as 'artefactId', '=', id)
      .execute()

    if (grants.length > 0) {
      await this.db
        .insertInto('grants')
        .values(grants.map(({ reader, level }) => ({ ...NO_TARGET, ...target, ...columnsOf(reader), level })))
        .execute()
    }
  }
}
