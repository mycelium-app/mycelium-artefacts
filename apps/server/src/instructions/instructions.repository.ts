import { Inject, Injectable } from '@nestjs/common'
import { sql } from 'kysely'

import { ALL_GROUPS_LAYER, GROUP_LAYER } from '../constants.js'
import { DB, type Db } from '../db/database.js'

export type StoredInstructions = {
  id: string
  title: string
  text: string
  layer: string
  version: number
  editedAt: Date
}

export type MissingPages = {
  collectionId: string
  ownerName: string
  pages: { layer: string; title: string; text?: string }[]
}

@Injectable()
export class InstructionsRepository {
  constructor(@Inject(DB) private readonly db: Db) {}

  async missing(ownerId: string): Promise<MissingPages> {
    return this.db.transaction().execute(async (transaction) => {
      const owner = await transaction
        .updateTable('users')
        .set({ keepsInstructions: true })
        .where('id', '=', ownerId)
        .returning('name')
        .executeTakeFirstOrThrow()

      const collectionId = await new InstructionsRepository(transaction).collection(ownerId)
      await sql`update pages set layer = null
        where owner_id = ${ownerId} and layer like ${`${GROUP_LAYER}%`}
        and not exists (select from groups where ${GROUP_LAYER} || groups.id = pages.layer)`.execute(
        transaction,
      )
      const missing = await sql<{ layer: string; title: string }>`
        select layer, title from (
          select ${ALL_GROUPS_LAYER}::text as layer, 'All groups' as title, -1 as position
          union all
          select ${GROUP_LAYER} || id, name, position from groups where owner_id = ${ownerId}
        ) wanted
        where not exists (select from pages where owner_id = ${ownerId} and pages.layer = wanted.layer)
        order by position, title`.execute(transaction)

      return { collectionId, ownerName: owner.name, pages: missing.rows }
    })
  }

  async missingAssistants(ownerId: string, wanted: MissingPages['pages']): Promise<MissingPages> {
    const { name: ownerName } = await this.db
      .selectFrom('users')
      .select('name')
      .where('id', '=', ownerId)
      .executeTakeFirstOrThrow()
    const stored = await this.list(ownerId)
    const layers = new Set(stored.map((page) => page.layer))

    return {
      collectionId: await this.collection(ownerId),
      ownerName,
      pages: wanted.filter((page) => !layers.has(page.layer)),
    }
  }

  list(ownerId: string): Promise<StoredInstructions[]> {
    return this.db
      .selectFrom('pages')
      .select(['id', 'title', 'body as text', 'layer', 'version', 'editedAt'])
      .where('ownerId', '=', ownerId)
      .where('layer', 'is not', null)
      .orderBy('position')
      .orderBy('createdAt')
      .$narrowType<{ layer: string }>()
      .execute()
  }

  private async collection(ownerId: string): Promise<string> {
    const found = await this.db
      .selectFrom('collections')
      .select('id')
      .where('ownerId', '=', ownerId)
      .where('builtin', '=', 'instructions')
      .executeTakeFirst()

    if (found) {
      return found.id
    }

    const { id } = await this.db
      .insertInto('collections')
      .values((values) => ({
        ownerId,
        name: 'Instructions',
        builtin: 'instructions' as const,
        position: values
          .selectFrom('collections')
          .select((select) =>
            select.fn.coalesce(select(select.fn.max('position'), '+', 1), select.lit(0)).as('next'),
          )
          .where('ownerId', '=', ownerId),
      }))
      .returning('id')
      .executeTakeFirstOrThrow()

    return id
  }
}
