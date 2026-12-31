import { Inject, Injectable } from '@nestjs/common'

import type { Agent, Person, Reader } from '../auth/actor.js'
import { hashToken, newToken } from '../auth/tokens.js'
import { CLOCK, type Clock } from '../common/clock.js'
import { forbidden, notFound, Problem } from '../common/problem.js'
import { CONFIG, type Config } from '../config/config.js'
import { CONNECTION_TOKEN_PREFIX, MCP_PATH, MYCELIUM_CLIENT_ID } from '../constants.js'
import { EventsService } from '../events/events.service.js'
import { GroupsService } from '../groups/groups.service.js'
import { MyceliumGroups } from '../imports/mycelium-groups.service.js'
import { InstructionsService } from '../instructions/instructions.service.js'
import { type ConnectionRow, ConnectionsRepository } from './connections.repository.js'
import { type AppGroups, type Connection, type NewConnection, publicKey } from './connections.schemas.js'
import { verifyCall } from './signed-call.js'

const groupReader = (id: string | null): Reader | null => (id ? { kind: 'group', id } : null)

type PersonConnection = { access: 'person'; name: string }

export type ToolCall = { tool: string; args: unknown; signature: string | undefined }

export type Follower = { ownerId: string; connectionId: string; hasAssistants: boolean }

@Injectable()
export class ConnectionsService {
  constructor(
    @Inject(CONFIG) private readonly config: Config,
    @Inject(CLOCK) private readonly clock: Clock,
    @Inject(ConnectionsRepository) private readonly connections: ConnectionsRepository,
    @Inject(GroupsService) private readonly groups: GroupsService,
    @Inject(MyceliumGroups) private readonly myceliumGroups: MyceliumGroups,
    @Inject(InstructionsService) private readonly instructions: InstructionsService,
    @Inject(EventsService) private readonly events: EventsService,
  ) {}

  async create(
    ownerId: string,
    request: NewConnection | PersonConnection,
  ): Promise<Connection & { token: string | null }> {
    const groupId = request.access === 'group' ? request.groupId : null

    if (groupId) {
      await this.groups.get(ownerId, groupId)
    }

    const token = `${CONNECTION_TOKEN_PREFIX}${newToken()}`
    const created = await this.connections.create({
      ownerId,
      name: request.name,
      actsAs: request.access === 'person' ? 'person' : 'agent',
      groupId,
      tokenHash: hashToken(token),
      network: request.access === 'all_groups' ? request.network : null,
      publicKey: request.access === 'all_groups' ? JSON.stringify(request.publicKey) : null,
      waitsForSignIn: request.access === 'group' && request.waitsForSignIn,
    })

    this.events.announce(ownerId, { type: 'connections' })

    const described = await this.described(created)

    return { ...described, token: created.waitsForSignIn ? null : token }
  }

  async signIn(
    ownerId: string,
    { groupId, name }: { groupId: string | null; name: string },
  ): Promise<string> {
    if (!groupId) {
      const { token } = await this.create(ownerId, { access: 'person', name })

      return token ?? ''
    }

    const waiting = await this.connections.findWaiting(ownerId, groupId)
    const token = `${CONNECTION_TOKEN_PREFIX}${newToken()}`

    if (waiting && (await this.connections.signIn(waiting.id, hashToken(token)))) {
      this.events.announce(ownerId, { type: 'connections' })

      return token
    }

    const created = await this.create(ownerId, { access: 'group', name, groupId, waitsForSignIn: false })

    return created.token ?? ''
  }

  async signInNetwork(
    ownerId: string,
    app: { clientId: string; name: string; network: string; publicKey: object },
  ): Promise<{ person: string; network: string }> {
    const tokens = {
      person: `${CONNECTION_TOKEN_PREFIX}${newToken()}`,
      network: `${CONNECTION_TOKEN_PREFIX}${newToken()}`,
    }
    const connection = {
      ...app,
      ownerId,
      actsAs: 'agent' as const,
      tokenHash: hashToken(tokens.network),
      publicKey: JSON.stringify(app.publicKey),
    }

    await this.connections.saveNetwork(connection, hashToken(tokens.person))
    this.events.announce(ownerId, { type: 'connections' })

    return tokens
  }

  async waitingGroup(ownerId: string): Promise<string | null> {
    const waiting = await this.connections.findWaiting(ownerId)

    return waiting?.groupId ?? null
  }

  async list(ownerId: string): Promise<Connection[]> {
    const rows = await this.connections.list(ownerId)

    return Promise.all(rows.map((row) => this.described(row)))
  }

  async delete(ownerId: string, id: string): Promise<void> {
    if (!(await this.connections.delete(ownerId, id))) {
      throw notFound('That connected app')
    }

    this.events.announce(ownerId, { type: 'connections' })
  }

  async revoke(token: string): Promise<void> {
    const ownerId = await this.connections.deleteWithToken(hashToken(token))

    if (ownerId) {
      this.events.announce(ownerId, { type: 'connections' })
    }
  }

  async replaceGroups(token: string, { groups, assistants }: AppGroups): Promise<Connection> {
    const connection = await this.authenticate(token)

    if (!connection.publicKey) {
      throw forbidden('one_group', 'This connection is for one group, so it has no groups to match.')
    }

    const { id, ownerId, clientId } = connection
    const isMycelium = clientId === MYCELIUM_CLIENT_ID
    const known = new Set((await this.connections.listGroups(id)).map((group) => group.externalId))
    const added = isMycelium ? groups.filter((group) => !known.has(group.id)) : []
    const places = await this.myceliumGroups.place(ownerId, added)

    await this.connections.replaceGroups(
      id,
      groups.map((group) => ({ ...group, groupId: places.get(group.id) ?? null })),
    )

    if (isMycelium) {
      await this.instructions.addAssistants(ownerId, assistants)
    }

    this.events.announce(connection.ownerId, { type: 'connections' })

    return this.described(connection)
  }

  async matchGroup(
    ownerId: string,
    id: string,
    externalId: string,
    groupId: string | null,
  ): Promise<Connection> {
    const connection = await this.connections.find(ownerId, id)

    if (!connection) {
      throw notFound('That connected app')
    }

    if (groupId) {
      await this.groups.get(ownerId, groupId)
    }

    if (!(await this.connections.matchGroup(id, externalId, groupId))) {
      throw notFound('That group of the connected app')
    }

    this.events.announce(ownerId, { type: 'connections' })

    return this.described(connection)
  }

  async authenticate(token: string): Promise<ConnectionRow & { ownerName: string }> {
    const connection = await this.connections.use(hashToken(token), this.clock.now())

    if (!connection) {
      throw new Problem(
        401,
        'connection_refused',
        'This connection was removed or its token is wrong. Connect again.',
      )
    }

    return connection
  }

  async authenticateAgent(token: string): Promise<ConnectionRow> {
    const connection = await this.authenticate(token)

    if (connection.actsAs !== 'agent') {
      throw forbidden('person_connection', 'This connection acts as a person, so it cannot call agent tools.')
    }

    return connection
  }

  async followerOf(token: string): Promise<Follower> {
    const connection = await this.authenticate(token)

    if (!connection.publicKey) {
      throw forbidden('one_group', 'This connection is for one group, so it cannot follow the instructions.')
    }

    return {
      ownerId: connection.ownerId,
      connectionId: connection.id,
      hasAssistants: connection.clientId === MYCELIUM_CLIENT_ID,
    }
  }

  async isMycelium(token: string): Promise<boolean> {
    const connection = await this.connections.use(hashToken(token), this.clock.now())

    return connection?.clientId === MYCELIUM_CLIENT_ID && connection.actsAs === 'agent'
  }

  async personOf(token: string): Promise<Person> {
    const connection = await this.authenticate(token)

    if (connection.actsAs !== 'person') {
      throw forbidden('agents_use_mcp', 'This connection is for agents. Use the MCP address instead.')
    }

    return { kind: 'person', ownerId: connection.ownerId, name: connection.ownerName }
  }

  async agentOf(token: string, call: ToolCall): Promise<Agent> {
    const connection = await this.authenticateAgent(token)
    const base = { kind: 'agent', ownerId: connection.ownerId, connectionId: connection.id } as const

    if (!connection.publicKey || !connection.network) {
      return { ...base, name: connection.name, reader: groupReader(connection.groupId), chatId: null }
    }

    const signed =
      call.signature &&
      (await verifyCall(call.signature, {
        network: connection.network,
        audience: `${this.config.origin}${MCP_PATH}`,
        tool: call.tool,
        args: call.args,
        publicKey: publicKey.parse(connection.publicKey),
        now: this.clock.now(),
      }))

    if (!signed) {
      throw forbidden(
        'call_not_signed',
        'The connected app did not sign this call correctly, so it was refused.',
      )
    }

    const isNew = await this.connections.recordCall(
      { keyId: signed.keyId, callId: signed.id, expiresAt: signed.expiresAt },
      this.clock.now(),
    )

    if (!isNew) {
      throw forbidden(
        'call_repeated',
        'This signed call was already used, so it was refused. Sign each call afresh.',
      )
    }

    const group = signed.group ? await this.connections.findGroup(connection.id, signed.group) : undefined

    if (signed.group && !group?.groupId) {
      throw forbidden(
        'group_not_matched',
        "This chat's group is not matched to a group in Artefacts. A person matches it in Settings, Connected apps.",
      )
    }

    const reader: Reader = group?.groupId
      ? { kind: 'group', id: group.groupId }
      : {
          kind: 'chat',
          id: await this.connections.chatOf({
            ownerId: connection.ownerId,
            network: connection.network,
            externalId: signed.chat,
            name: signed.agent,
          }),
        }

    return {
      ...base,
      name: signed.agent,
      reader,
      chatId: signed.chat,
      isMycelium: connection.clientId === MYCELIUM_CLIENT_ID,
    }
  }

  private async described(row: ConnectionRow): Promise<Connection> {
    return {
      id: row.id,
      name: row.name,
      access: row.actsAs === 'person' ? 'person' : row.publicKey ? 'all_groups' : 'group',
      groupId: row.groupId,
      network: row.network,
      waitsForSignIn: row.waitsForSignIn,
      createdAt: row.createdAt,
      lastUsedAt: row.lastUsedAt,
      groups: row.publicKey ? await this.connections.listGroups(row.id) : [],
    }
  }
}
