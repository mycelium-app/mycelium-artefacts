import { Inject, Injectable } from '@nestjs/common'

import type { Target } from '../access/access.schemas.js'
import { DB, type Db } from '../db/database.js'

const COLUMN = { artefact: 'artefactId', page: 'pageId', collection: 'collectionId' } as const

@Injectable()
export class StarsRepository {
  constructor(@Inject(DB) private readonly db: Db) {}

  async create(userId: string, target: Target): Promise<void> {
    await this.db
      .insertInto('stars')
      .values({
        userId,
        artefactId: null,
        pageId: null,
        collectionId: null,
        [COLUMN[target.kind]]: target.id,
      })
      .onConflict((existing) => existing.doNothing())
      .execute()
  }

  async delete(userId: string, target: Target): Promise<void> {
    await this.db
      .deleteFrom('stars')
      .where('userId', '=', userId)
      .where(COLUMN[target.kind], '=', target.id)
      .execute()
  }
}
