import { Inject, Injectable } from '@nestjs/common'

import { DB, type Db } from '../db/database.js'
import type { VersionRule } from '../retention/retention.schemas.js'
import type { Appearance } from '../settings/settings.schemas.js'
import type { Person } from './actor.js'

type PersonSettings = {
  appearance: Appearance
  designSystemId: string | null
  versionsToKeep: VersionRule
}

@Injectable()
export class PeopleRepository {
  constructor(@Inject(DB) private readonly db: Db) {}

  async save(identity: { issuer: string; subject: string; name: string }): Promise<string> {
    const saved = await this.db
      .insertInto('users')
      .values(identity)
      .onConflict((existing) => existing.columns(['issuer', 'subject']).doUpdateSet({ name: identity.name }))
      .returning('id')
      .executeTakeFirstOrThrow()

    return saved.id
  }

  settings(id: string): Promise<PersonSettings> {
    return this.db
      .selectFrom('users')
      .select(['appearance', 'designSystemId', 'versionsToKeep'])
      .where('id', '=', id)
      .executeTakeFirstOrThrow()
  }

  async updateSettings(
    id: string,
    change: { [Name in keyof PersonSettings]?: PersonSettings[Name] | undefined },
  ): Promise<void> {
    await this.db
      .updateTable('users')
      .set((column) => ({
        appearance: change.appearance ?? column.ref('appearance'),
        designSystemId:
          change.designSystemId === undefined ? column.ref('designSystemId') : change.designSystemId,
        versionsToKeep:
          change.versionsToKeep === undefined ? column.ref('versionsToKeep') : change.versionsToKeep,
      }))
      .where('id', '=', id)
      .execute()
  }

  async createSession(session: { tokenHash: string; userId: string; expiresAt: Date }): Promise<void> {
    await this.db.insertInto('sessions').values(session).execute()
  }

  async findBySession(tokenHash: string, now: Date): Promise<Person | undefined> {
    const found = await this.db
      .selectFrom('sessions')
      .innerJoin('users', 'users.id', 'sessions.userId')
      .select(['users.id', 'users.name'])
      .where('tokenHash', '=', tokenHash)
      .where('expiresAt', '>', now)
      .executeTakeFirst()

    return found && { kind: 'person', ownerId: found.id, name: found.name }
  }

  async deleteSession(tokenHash: string): Promise<void> {
    await this.db.deleteFrom('sessions').where('tokenHash', '=', tokenHash).execute()
  }

  async deleteExpiredSessions(now: Date): Promise<void> {
    await this.db.deleteFrom('sessions').where('expiresAt', '<=', now).execute()
  }
}
