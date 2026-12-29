import { Inject, Injectable } from '@nestjs/common'
import type { Insertable, Selectable } from 'kysely'

import { DB, type Db } from '../db/database.js'
import type { Database } from '../db/schema.js'
import type { SuggestionTarget } from './suggestions.schemas.js'

export type SuggestionRow = Selectable<Database['suggestions']>

const COLUMN = { artefact: 'artefactId', page: 'pageId' } as const

@Injectable()
export class SuggestionsRepository {
  constructor(@Inject(DB) private readonly db: Db) {}

  async create(suggestion: Insertable<Database['suggestions']>): Promise<string> {
    const { id } = await this.db
      .insertInto('suggestions')
      .values(suggestion)
      .returning('id')
      .executeTakeFirstOrThrow()

    return id
  }

  listOpen(target: SuggestionTarget): Promise<SuggestionRow[]> {
    return this.db
      .selectFrom('suggestions')
      .selectAll()
      .where(COLUMN[target.kind], '=', target.id)
      .where('state', '=', 'requested')
      .orderBy('createdAt')
      .execute()
  }

  listDecided(connectionId: string, since: Date): Promise<SuggestionRow[]> {
    return this.db
      .selectFrom('suggestions')
      .selectAll()
      .where('connectionId', '=', connectionId)
      .where('decidedAt', '>', since)
      .orderBy('decidedAt')
      .orderBy('id')
      .execute()
  }

  find(ownerId: string, id: string): Promise<SuggestionRow | undefined> {
    return this.db
      .selectFrom('suggestions')
      .selectAll()
      .where('ownerId', '=', ownerId)
      .where('id', '=', id)
      .executeTakeFirst()
  }

  async decide(id: string, state: 'accepted' | 'declined', now: Date): Promise<boolean> {
    const decided = await this.db
      .updateTable('suggestions')
      .set({ state, decidedAt: now })
      .where('id', '=', id)
      .where('state', '=', 'requested')
      .executeTakeFirst()

    return decided.numUpdatedRows > 0n
  }
}
