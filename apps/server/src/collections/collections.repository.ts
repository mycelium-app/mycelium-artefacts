import { Inject, Injectable } from '@nestjs/common'
import { type Insertable, sql, type Updateable } from 'kysely'

import { DB, type Db } from '../db/database.js'
import type { Database } from '../db/schema.js'
import type { Collection } from './collections.schemas.js'

@Injectable()
export class CollectionsRepository {
  constructor(@Inject(DB) private readonly db: Db) {}

  async create(collection: Omit<Insertable<Database['collections']>, 'position'>): Promise<string> {
    const { id } = await this.db
      .insertInto('collections')
      .values((values) => ({
        ...collection,
        position: values
          .selectFrom('collections')
          .select((select) =>
            select.fn.coalesce(select(select.fn.max('position'), '+', 1), select.lit(0)).as('next'),
          )
          .where('ownerId', '=', collection.ownerId),
      }))
      .returning('id')
      .executeTakeFirstOrThrow()

    return id
  }

  list(ownerId: string, filter: { id?: string; readerId?: string } = {}): Promise<Collection[]> {
    return this.db
      .selectFrom('collections as collection')
      .leftJoin('addresses', 'addresses.collectionId', 'collection.id')
      .select([
        'collection.id',
        'collection.name',
        'collection.description',
        'collection.icon',
        'collection.colour',
        'collection.position',
        'collection.builtin',
        'addresses.name as address',
        sql<boolean>`coalesce(addresses.public, false)`.as('isPublic'),
        sql<boolean>`exists (select from stars where collection_id = collection.id and user_id = collection.owner_id)`.as(
          'isStarred',
        ),
      ])
      .select(
        sql<string[]>`array(select group_id from grants where collection_id = collection.id
          and level <> 'none' and group_id is not null order by group_id)`.as('groupIds'),
      )
      .where('collection.ownerId', '=', ownerId)
      .$if(filter.id !== undefined, (query) => query.where('collection.id', '=', filter.id ?? ''))
      .$if(filter.readerId !== undefined, (query) =>
        query.where(sql<boolean>`collection_level(collection.id, ${filter.readerId}::uuid) <> 'none'`),
      )
      .orderBy('collection.position')
      .orderBy('collection.name')
      .execute()
  }

  async update(id: string, change: Updateable<Database['collections']>): Promise<void> {
    await this.db.updateTable('collections').set(change).where('id', '=', id).execute()
  }

  async place(ids: string[]): Promise<void> {
    await sql`update collections set position = place.ordinality - 1
      from unnest(${ids}::uuid[]) with ordinality as place (id) where collections.id = place.id`.execute(
      this.db,
    )
  }

  async delete(id: string): Promise<void> {
    await this.db.deleteFrom('collections').where('id', '=', id).execute()
  }
}
