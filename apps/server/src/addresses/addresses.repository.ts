import { Inject, Injectable } from '@nestjs/common'

import type { Target } from '../access/access.schemas.js'
import { DB, type Db } from '../db/database.js'

export type SavedAddress = { name: string; isPublic: boolean; target: Target }

const COLUMN = { artefact: 'artefactId', page: 'pageId', collection: 'collectionId' } as const

@Injectable()
export class AddressesRepository {
  constructor(@Inject(DB) private readonly db: Db) {}

  async save(target: Target, name: string, isPublic: boolean): Promise<void> {
    await this.db
      .insertInto('addresses')
      .values({
        artefactId: null,
        pageId: null,
        collectionId: null,
        [COLUMN[target.kind]]: target.id,
        name,
        public: isPublic,
      })
      .onConflict((existing) =>
        existing.columns(['artefactId', 'pageId', 'collectionId']).doUpdateSet({ name, public: isPublic }),
      )
      .execute()
  }

  async find(name: string): Promise<SavedAddress | undefined> {
    const row = await this.db
      .selectFrom('addresses')
      .select(['artefactId', 'pageId', 'collectionId', 'public'])
      .where('name', '=', name)
      .executeTakeFirst()

    if (!row) {
      return undefined
    }

    const target: Target = row.artefactId
      ? { kind: 'artefact', id: row.artefactId }
      : row.pageId
        ? { kind: 'page', id: row.pageId }
        : { kind: 'collection', id: row.collectionId ?? '' }

    return { name, isPublic: row.public, target }
  }

  async of(target: Target): Promise<{ name: string; isPublic: boolean } | undefined> {
    const row = await this.db
      .selectFrom('addresses')
      .select(['name', 'public'])
      .where(COLUMN[target.kind], '=', target.id)
      .executeTakeFirst()

    return row && { name: row.name, isPublic: row.public }
  }

  async startingWith(prefix: string): Promise<Set<string>> {
    const rows = await this.db
      .selectFrom('addresses')
      .select('name')
      .where('name', 'like', `${prefix}%`)
      .execute()

    return new Set(rows.map((row) => row.name))
  }
}
