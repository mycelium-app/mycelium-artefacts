import { Inject, Injectable } from '@nestjs/common'
import type { Insertable, Selectable } from 'kysely'

import { MYCELIUM_NETWORK } from '../constants.js'
import { DB, type Db } from '../db/database.js'
import type { Database } from '../db/schema.js'

export type ConnectionRow = Selectable<Database['connections']>
export type ConnectionGroup = { externalId: string; externalName: string; groupId: string | null }

@Injectable()
export class ConnectionsRepository {
  constructor(@Inject(DB) private readonly db: Db) {}

  create(connection: Insertable<Database['connections']>): Promise<ConnectionRow> {
    return this.db.insertInto('connections').values(connection).returningAll().executeTakeFirstOrThrow()
  }

  list(ownerId: string): Promise<ConnectionRow[]> {
    return this.db
      .selectFrom('connections')
      .selectAll()
      .where('ownerId', '=', ownerId)
      .where('partOf', 'is', null)
      .orderBy('createdAt')
      .execute()
  }

  find(ownerId: string, id: string): Promise<ConnectionRow | undefined> {
    return this.db
      .selectFrom('connections')
      .selectAll()
      .where('ownerId', '=', ownerId)
      .where('id', '=', id)
      .executeTakeFirst()
  }

  findClient(ownerId: string, clientId: string): Promise<ConnectionRow | undefined> {
    return this.db
      .selectFrom('connections')
      .selectAll()
      .where('ownerId', '=', ownerId)
      .where('clientId', '=', clientId)
      .where('partOf', 'is', null)
      .orderBy('createdAt', 'desc')
      .limit(1)
      .executeTakeFirst()
  }

  findWaiting(ownerId: string, groupId?: string): Promise<ConnectionRow | undefined> {
    return this.db
      .selectFrom('connections')
      .selectAll()
      .where('ownerId', '=', ownerId)
      .where('waitsForSignIn', '=', true)
      .$if(groupId !== undefined, (query) => query.where('groupId', '=', groupId ?? ''))
      .orderBy('createdAt', 'desc')
      .limit(1)
      .executeTakeFirst()
  }

  async saveNetwork(connection: Insertable<Database['connections']>, personTokenHash: string): Promise<void> {
    const { ownerId, name, clientId, tokenHash, publicKey } = connection

    await this.db.transaction().execute(async (transaction) => {
      const { id } = await transaction
        .insertInto('connections')
        .values(connection)
        .onConflict((existing) =>
          existing
            .columns(['ownerId', 'clientId', 'network'])
            .where('partOf', 'is', null)
            .doUpdateSet({ tokenHash, publicKey }),
        )
        .returning('id')
        .executeTakeFirstOrThrow()

      await transaction.deleteFrom('connections').where('partOf', '=', id).execute()
      await transaction
        .insertInto('connections')
        .values({ ownerId, name, clientId, actsAs: 'person', tokenHash: personTokenHash, partOf: id })
        .execute()
    })
  }

  async signIn(id: string, tokenHash: string): Promise<boolean> {
    const signedIn = await this.db
      .updateTable('connections')
      .set({ tokenHash, waitsForSignIn: false })
      .where('id', '=', id)
      .where('waitsForSignIn', '=', true)
      .executeTakeFirst()

    return signedIn.numUpdatedRows > 0n
  }

  async use(tokenHash: string, now: Date): Promise<(ConnectionRow & { ownerName: string }) | undefined> {
    return this.db
      .updateTable('connections')
      .from('users')
      .set({ lastUsedAt: now })
      .whereRef('users.id', '=', 'connections.ownerId')
      .where('tokenHash', '=', tokenHash)
      .returningAll('connections')
      .returning('users.name as ownerName')
      .executeTakeFirst()
  }

  async delete(ownerId: string, id: string): Promise<boolean> {
    const deleted = await this.db
      .deleteFrom('connections')
      .where('ownerId', '=', ownerId)
      .where('id', '=', id)
      .executeTakeFirst()

    return deleted.numDeletedRows > 0n
  }

  async replaceGroups(
    connectionId: string,
    groups: { id: string; name: string; groupId: string | null }[],
  ): Promise<void> {
    await this.db.transaction().execute(async (transaction) => {
      const kept = groups.map((group) => group.id)

      await transaction
        .deleteFrom('connectionGroups')
        .where('connectionId', '=', connectionId)
        .$if(kept.length > 0, (query) => query.where('externalId', 'not in', kept))
        .execute()

      if (groups.length > 0) {
        await transaction
          .insertInto('connectionGroups')
          .values(
            groups.map(({ id, name, groupId }) => ({
              connectionId,
              externalId: id,
              externalName: name,
              groupId,
            })),
          )
          .onConflict((existing) =>
            existing
              .columns(['connectionId', 'externalId'])
              .doUpdateSet((update) => ({ externalName: update.ref('excluded.externalName') })),
          )
          .execute()
      }
    })
  }

  listGroups(connectionId: string): Promise<ConnectionGroup[]> {
    return this.db
      .selectFrom('connectionGroups')
      .select(['externalId', 'externalName', 'groupId'])
      .where('connectionId', '=', connectionId)
      .orderBy('externalName')
      .execute()
  }

  findGroup(connectionId: string, externalId: string): Promise<ConnectionGroup | undefined> {
    return this.db
      .selectFrom('connectionGroups')
      .select(['externalId', 'externalName', 'groupId'])
      .where('connectionId', '=', connectionId)
      .where('externalId', '=', externalId)
      .executeTakeFirst()
  }

  async matchGroup(connectionId: string, externalId: string, groupId: string | null): Promise<boolean> {
    const matched = await this.db
      .updateTable('connectionGroups')
      .set({ groupId })
      .where('connectionId', '=', connectionId)
      .where('externalId', '=', externalId)
      .executeTakeFirst()

    return matched.numUpdatedRows > 0n
  }

  async chatOf(chat: {
    ownerId: string
    network: string
    externalId: string
    name: string
  }): Promise<string> {
    const imported = await this.db
      .updateTable('chats')
      .set({ network: chat.network, name: chat.name })
      .where('ownerId', '=', chat.ownerId)
      .where('network', '=', MYCELIUM_NETWORK)
      .where('externalId', '=', chat.externalId)
      .where(({ not, exists, selectFrom }) =>
        not(
          exists(
            selectFrom('chats as known')
              .select('known.id')
              .where('known.ownerId', '=', chat.ownerId)
              .where('known.network', '=', chat.network)
              .where('known.externalId', '=', chat.externalId),
          ),
        ),
      )
      .returning('id')
      .executeTakeFirst()

    if (imported) {
      return imported.id
    }

    const { id } = await this.db
      .insertInto('chats')
      .values(chat)
      .onConflict((existing) =>
        existing.columns(['ownerId', 'network', 'externalId']).doUpdateSet({ name: chat.name }),
      )
      .returning('id')
      .executeTakeFirstOrThrow()

    return id
  }

  async recordCall(call: { keyId: string; callId: string; expiresAt: Date }, now: Date): Promise<boolean> {
    await this.db.deleteFrom('usedCalls').where('expiresAt', '<', now).execute()

    const recorded = await this.db
      .insertInto('usedCalls')
      .values(call)
      .onConflict((existing) => existing.doNothing())
      .executeTakeFirst()

    return (recorded.numInsertedOrUpdatedRows ?? 0n) > 0n
  }
}
