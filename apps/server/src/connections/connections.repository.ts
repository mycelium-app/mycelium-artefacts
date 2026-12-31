import { Inject, Injectable } from '@nestjs/common'
import { type Insertable, type Selectable, sql } from 'kysely'

import { LAST_USED_ACCURACY_MS, MYCELIUM_CLIENT_ID, MYCELIUM_NETWORK } from '../constants.js'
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
    const { ownerId, name, clientId, network, tokenHash, publicKey } = connection

    await this.db.transaction().execute(async (transaction) => {
      await transaction
        .updateTable('connections')
        .set({ clientId })
        .where('id', '=', ({ selectFrom }) =>
          selectFrom('connections as made')
            .select('made.id')
            .where('made.ownerId', '=', ownerId)
            .where('made.network', '=', network ?? '')
            .where('made.clientId', 'is', null)
            .orderBy('made.lastUsedAt', (order) => order.desc().nullsLast())
            .orderBy('made.createdAt', 'desc')
            .limit(1),
        )
        .where(({ not, exists, selectFrom }) =>
          not(
            exists(
              selectFrom('connections as signedIn')
                .select('signedIn.id')
                .where('signedIn.ownerId', '=', ownerId)
                .where('signedIn.network', '=', network ?? '')
                .where('signedIn.clientId', '=', clientId ?? ''),
            ),
          ),
        )
        .execute()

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
    const connection = await this.db
      .selectFrom('connections')
      .innerJoin('users', 'users.id', 'connections.ownerId')
      .selectAll('connections')
      .select('users.name as ownerName')
      .where('tokenHash', '=', tokenHash)
      .executeTakeFirst()
    const lastUsedAt = connection?.lastUsedAt?.getTime() ?? 0

    if (connection && now.getTime() - lastUsedAt >= LAST_USED_ACCURACY_MS) {
      await this.withoutDiskWait((db) =>
        db.updateTable('connections').set({ lastUsedAt: now }).where('id', '=', connection.id).execute(),
      )
    }

    return connection
  }

  async delete(ownerId: string, id: string): Promise<boolean> {
    const deleted = await this.db.transaction().execute(async (transaction) => {
      const connection = await transaction
        .deleteFrom('connections')
        .where('ownerId', '=', ownerId)
        .where('id', '=', id)
        .returningAll()
        .executeTakeFirst()
      await this.releaseChats(transaction, connection)

      return connection
    })

    return deleted !== undefined
  }

  async deleteWithToken(tokenHash: string): Promise<string | undefined> {
    const deleted = await this.db.transaction().execute(async (transaction) => {
      const connection = await transaction
        .deleteFrom('connections')
        .where('id', '=', ({ selectFrom }) =>
          selectFrom('connections as held')
            .select(({ fn }) => fn.coalesce('held.partOf', 'held.id').as('id'))
            .where('held.tokenHash', '=', tokenHash),
        )
        .returningAll()
        .executeTakeFirst()
      await this.releaseChats(transaction, connection)

      return connection
    })

    return deleted?.ownerId
  }

  private async releaseChats(db: Db, connection: ConnectionRow | undefined): Promise<void> {
    if (connection?.clientId !== MYCELIUM_CLIENT_ID || !connection.network) {
      return
    }

    await db
      .updateTable('chats')
      .set({ network: MYCELIUM_NETWORK })
      .where('ownerId', '=', connection.ownerId)
      .where('network', '=', connection.network)
      .where('externalId', 'not in', ({ selectFrom }) =>
        selectFrom('chats as released')
          .select('released.externalId')
          .where('released.ownerId', '=', connection.ownerId)
          .where('released.network', '=', MYCELIUM_NETWORK),
      )
      .execute()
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
    const known = await this.db
      .selectFrom('chats')
      .select(['id', 'name'])
      .where('ownerId', '=', chat.ownerId)
      .where('network', '=', chat.network)
      .where('externalId', '=', chat.externalId)
      .executeTakeFirst()

    if (known?.name === chat.name) {
      return known.id
    }

    const imported = await this.db
      .updateTable('chats')
      .set({ network: chat.network, name: chat.name })
      .where('id', '=', ({ selectFrom }) =>
        selectFrom('chats as held')
          .select('held.id')
          .where('held.ownerId', '=', chat.ownerId)
          .where('held.externalId', '=', chat.externalId)
          .where(({ eb, or, selectFrom: from }) =>
            or([
              eb('held.network', '=', MYCELIUM_NETWORK),
              eb(
                'held.network',
                'in',
                from('connections')
                  .select('connections.network')
                  .where('connections.ownerId', '=', chat.ownerId)
                  .where('connections.clientId', '=', MYCELIUM_CLIENT_ID)
                  .where('connections.network', 'is not', null)
                  .$narrowType<{ network: string }>(),
              ),
            ]),
          )
          .orderBy(({ eb }) => eb('held.network', '=', MYCELIUM_NETWORK))
          .limit(1),
      )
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
    const recorded = await this.withoutDiskWait((db) =>
      db
        .with('expired', (query) => query.deleteFrom('usedCalls').where('expiresAt', '<', now))
        .insertInto('usedCalls')
        .values(call)
        .onConflict((existing) => existing.doNothing())
        .executeTakeFirst(),
    )

    return (recorded.numInsertedOrUpdatedRows ?? 0n) > 0n
  }

  private withoutDiskWait<Result>(work: (db: Db) => Promise<Result>): Promise<Result> {
    return this.db.transaction().execute(async (transaction) => {
      await sql`set local synchronous_commit = off`.execute(transaction)

      return work(transaction)
    })
  }
}
