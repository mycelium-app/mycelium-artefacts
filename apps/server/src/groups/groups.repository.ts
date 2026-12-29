import { Inject, Injectable } from '@nestjs/common'
import { sql, type Updateable } from 'kysely'

import { DB, type Db } from '../db/database.js'
import type { Database } from '../db/schema.js'

const COLUMNS = ['id', 'name', 'icon', 'colour', 'position'] as const

export type Group = { id: string; name: string; icon: string | null; colour: string | null; position: number }

@Injectable()
export class GroupsRepository {
  constructor(@Inject(DB) private readonly db: Db) {}

  create(
    ownerId: string,
    group: { name: string; icon?: string | null; colour?: string | null },
  ): Promise<Group> {
    return this.db
      .insertInto('groups')
      .values((values) => ({
        ...group,
        ownerId,
        position: values
          .selectFrom('groups')
          .select((select) =>
            select.fn.coalesce(select(select.fn.max('position'), '+', 1), select.lit(0)).as('next'),
          )
          .where('ownerId', '=', ownerId),
      }))
      .returning(COLUMNS)
      .executeTakeFirstOrThrow()
  }

  list(ownerId: string): Promise<Group[]> {
    return this.db
      .selectFrom('groups')
      .select(COLUMNS)
      .where('ownerId', '=', ownerId)
      .orderBy('position')
      .orderBy('name')
      .execute()
  }

  find(ownerId: string, id: string): Promise<Group | undefined> {
    return this.db
      .selectFrom('groups')
      .select(COLUMNS)
      .where('ownerId', '=', ownerId)
      .where('id', '=', id)
      .executeTakeFirst()
  }

  update(ownerId: string, id: string, change: Updateable<Database['groups']>): Promise<Group | undefined> {
    return this.db
      .updateTable('groups')
      .set(change)
      .where('ownerId', '=', ownerId)
      .where('id', '=', id)
      .returning(COLUMNS)
      .executeTakeFirst()
  }

  async handOver(from: string, to: string): Promise<void> {
    await this.db
      .insertInto('grants')
      .columns(['artefactId', 'pageId', 'collectionId', 'groupId', 'level'])
      .expression((query) =>
        query
          .selectFrom('grants')
          .select(['artefactId', 'pageId', 'collectionId', sql<string>`${to}::uuid`.as('groupId'), 'level'])
          .where('groupId', '=', from),
      )
      .onConflict((existing) =>
        existing
          .columns(['artefactId', 'pageId', 'collectionId', 'groupId', 'chatId'])
          .doUpdateSet({ level: sql`greatest(grants.level, excluded.level)` }),
      )
      .execute()
  }

  async delete(ownerId: string, id: string): Promise<boolean> {
    const deleted = await this.db
      .deleteFrom('groups')
      .where('ownerId', '=', ownerId)
      .where('id', '=', id)
      .executeTakeFirst()

    return deleted.numDeletedRows > 0n
  }
}
