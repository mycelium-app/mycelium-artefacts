import { createHash } from 'node:crypto'

import { Inject, Injectable } from '@nestjs/common'
import { z } from 'zod'

import type { Person } from '../auth/actor.js'
import { hashToken, newToken, seal, unseal } from '../auth/tokens.js'
import { CLOCK, type Clock } from '../common/clock.js'
import { badRequest } from '../common/problem.js'
import { CONFIG, type Config } from '../config/config.js'
import { ConnectionsService } from '../connections/connections.service.js'
import {
  AUTHORIZATION_CODE_SECONDS,
  MCP_PATH,
  MYCELIUM_CLIENT_ID,
  MYCELIUM_RETURN_PATH,
  WORKSPACES_CLIENT_ID,
} from '../constants.js'
import { GroupsService } from '../groups/groups.service.js'
import { OauthRepository } from './oauth.repository.js'
import type {
  Authorization,
  AuthorizationAnswer,
  AuthorizationDetails,
  Registration,
  TokenRequest,
  Tokens,
} from './oauth.schemas.js'

const client = z.object({ name: z.string(), redirectUris: z.array(z.string()) })

type Client = z.infer<typeof client> & { actsAs: AuthorizationDetails['actsAs'] }

const WORKSPACES: Client = {
  name: 'Workspaces',
  redirectUris: ['http://127.0.0.1/callback', 'http://[::1]/callback'],
  actsAs: 'person',
}

function isRegistered(app: Client, address: string): boolean {
  if (app.redirectUris.includes(address)) {
    return true
  }

  const wanted = new URL(address)
  const anyPort = (url: URL) => `${url.protocol}//${url.hostname}${url.pathname}${url.search}`

  return (
    wanted.protocol === 'http:' && app.redirectUris.some((each) => anyPort(new URL(each)) === anyPort(wanted))
  )
}

function returnsTo(
  app: Client,
  { client_id: clientId, redirect_uri: address, device }: Authorization,
): string {
  if (app.actsAs === 'agent' || clientId === MYCELIUM_CLIENT_ID) {
    return new URL(address).host
  }

  return device ? `${app.name} on ${device}` : app.name
}

@Injectable()
export class OauthService {
  constructor(
    @Inject(CONFIG) private readonly config: Config,
    @Inject(CLOCK) private readonly clock: Clock,
    @Inject(OauthRepository) private readonly codes: OauthRepository,
    @Inject(ConnectionsService) private readonly connections: ConnectionsService,
    @Inject(GroupsService) private readonly groups: GroupsService,
  ) {}

  register({ client_name: name, redirect_uris: redirectUris }: Registration): string {
    return seal(this.config.sessionSecret, 'oauth-client', { name, redirectUris } satisfies z.infer<
      typeof client
    >)
  }

  async details(person: Person, request: Authorization): Promise<AuthorizationDetails> {
    const app = this.requested(request)

    return {
      appName: app.name,
      returnsTo: returnsTo(app, request),
      actsAs: app.actsAs,
      groupId: app.actsAs === 'agent' ? await this.connections.waitingGroup(person.ownerId) : null,
    }
  }

  async answer(person: Person, { request, allow, groupId }: AuthorizationAnswer): Promise<string> {
    const app = this.requested(request)

    const address = new URL(request.redirect_uri)
    address.searchParams.set('iss', this.config.origin)

    if (request.state !== undefined) {
      address.searchParams.set('state', request.state)
    }

    if (!allow) {
      address.searchParams.set('error', 'access_denied')

      return address.href
    }

    if (app.actsAs === 'agent') {
      if (!groupId) {
        throw badRequest('group_required', 'Choose a group.')
      }

      await this.groups.get(person.ownerId, groupId)
    }

    const isMycelium = request.client_id === MYCELIUM_CLIENT_ID
    const code = newToken()
    await this.codes.createCode({
      codeHash: hashToken(code),
      ownerId: person.ownerId,
      groupId: app.actsAs === 'agent' ? groupId : null,
      clientId: request.client_id,
      redirectUri: request.redirect_uri,
      codeChallenge: request.code_challenge,
      network: isMycelium ? (request.network ?? null) : null,
      publicKey: isMycelium ? (request.public_key ?? null) : null,
      expiresAt: new Date(this.clock.now().getTime() + AUTHORIZATION_CODE_SECONDS * 1000),
    })
    address.searchParams.set('code', code)

    return address.href
  }

  async exchange(request: TokenRequest): Promise<Tokens | undefined> {
    const code = await this.codes.takeCode(hashToken(request.code), this.clock.now())
    const app = this.clientOf(request.client_id)
    const challenge = createHash('sha256').update(request.code_verifier).digest('base64url')

    if (
      !code ||
      !app ||
      code.clientId !== request.client_id ||
      code.redirectUri !== request.redirect_uri ||
      code.codeChallenge !== challenge
    ) {
      return undefined
    }

    if (code.network && code.publicKey) {
      const tokens = await this.connections.signInNetwork(code.ownerId, {
        clientId: code.clientId,
        name: app.name,
        network: code.network,
        publicKey: { kty: 'OKP', crv: 'Ed25519', x: code.publicKey },
      })

      return { access_token: tokens.person, network_token: tokens.network }
    }

    return {
      access_token: await this.connections.signIn(code.ownerId, { groupId: code.groupId, name: app.name }),
    }
  }

  private requested(request: Authorization): Client {
    const app = this.clientOf(request.client_id)

    if (!app || !isRegistered(app, request.redirect_uri)) {
      throw badRequest(
        'app_not_registered',
        'The app that sent you here is not registered with this address. Connect it again from the app.',
      )
    }

    const hasNetwork = request.network !== undefined && request.public_key !== undefined

    if (request.client_id === MYCELIUM_CLIENT_ID && !hasNetwork) {
      throw badRequest('network_required', 'Mycelium did not send its network ID and public key.')
    }

    if (
      request.resource !== undefined &&
      request.resource.replace(/\/+$/, '') !== `${this.config.origin}${MCP_PATH}`
    ) {
      throw badRequest(
        'wrong_resource',
        `The app asked for another address. In the app, use ${this.config.origin}${MCP_PATH}.`,
      )
    }

    return app
  }

  private clientOf(clientId: string): Client | undefined {
    if (clientId === WORKSPACES_CLIENT_ID) {
      return WORKSPACES
    }

    if (clientId === MYCELIUM_CLIENT_ID) {
      return this.config.myceliumUrl
        ? {
            name: 'Mycelium',
            redirectUris: [`${this.config.myceliumUrl}${MYCELIUM_RETURN_PATH}`],
            actsAs: 'person',
          }
        : undefined
    }

    const { data } = client.safeParse(unseal(this.config.sessionSecret, 'oauth-client', clientId))

    return data && { ...data, actsAs: 'agent' }
  }
}
