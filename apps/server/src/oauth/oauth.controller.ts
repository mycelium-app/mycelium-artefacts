import {
  Body,
  Controller,
  Get,
  Header,
  Headers,
  HttpCode,
  Inject,
  Options,
  Post,
  Query,
  Res,
} from '@nestjs/common'
import type { Response } from 'express'

import { CurrentPerson, type Person, Public } from '../auth/actor.js'
import { refuseApps } from '../auth/credentials.js'
import { CONFIG, type Config } from '../config/config.js'
import {
  API_NAME,
  INSTRUCTIONS_EXTENSION,
  MCP_PATH,
  PERSON_EXTENSION,
  RESOURCE_METADATA_PATH,
  RUNTIME_CLIENT_ID,
} from '../constants.js'
import { ConnectionsService } from '../connections/connections.service.js'
import {
  type Authorization,
  authorization,
  type AuthorizationAnswer,
  authorizationAnswer,
  type AuthorizationDetails,
  registration,
  revocationRequest,
  tokenRequest,
} from './oauth.schemas.js'
import { OauthService } from './oauth.service.js'

const SERVER_METADATA_PATH = '/.well-known/oauth-authorization-server'

@Controller()
export class OauthController {
  constructor(
    @Inject(OauthService) private readonly oauth: OauthService,
    @Inject(ConnectionsService) private readonly connections: ConnectionsService,
    @Inject(CONFIG) private readonly config: Config,
  ) {}

  @Public()
  @Get([RESOURCE_METADATA_PATH, '/.well-known/oauth-protected-resource'])
  @Header('Access-Control-Allow-Origin', '*')
  resource() {
    return {
      resource: `${this.config.origin}${MCP_PATH}`,
      resource_name: 'Artefacts',
      authorization_servers: [this.config.origin],
      bearer_methods_supported: ['header'],
      'mycelium/extensions': [INSTRUCTIONS_EXTENSION, PERSON_EXTENSION],
      [PERSON_EXTENSION]: {
        api: API_NAME,
        client_id: RUNTIME_CLIENT_ID,
        deletes_matches: true,
        removed_at: 'Settings, Connected apps',
      },
    }
  }

  @Public()
  @Get(SERVER_METADATA_PATH)
  @Header('Access-Control-Allow-Origin', '*')
  server() {
    const { origin } = this.config

    return {
      issuer: origin,
      authorization_endpoint: `${origin}/oauth/authorize`,
      token_endpoint: `${origin}/oauth/token`,
      registration_endpoint: `${origin}/oauth/register`,
      revocation_endpoint: `${origin}/oauth/revoke`,
      response_types_supported: ['code'],
      grant_types_supported: ['authorization_code'],
      code_challenge_methods_supported: ['S256'],
      token_endpoint_auth_methods_supported: ['none'],
      revocation_endpoint_auth_methods_supported: ['none'],
      authorization_response_iss_parameter_supported: true,
    }
  }

  @Public()
  @Options(['/oauth/register', '/oauth/token', '/oauth/revoke', RESOURCE_METADATA_PATH, SERVER_METADATA_PATH])
  @HttpCode(204)
  @Header('Access-Control-Allow-Origin', '*')
  @Header('Access-Control-Allow-Headers', 'content-type, mcp-protocol-version')
  preflight(): void {}

  @Public()
  @Post('oauth/register')
  @Header('Access-Control-Allow-Origin', '*')
  @Header('Cache-Control', 'no-store')
  register(@Body() body: unknown, @Res({ passthrough: true }) response: Response) {
    const parsed = registration.safeParse(body)

    if (!parsed.success) {
      response.status(400)

      return {
        error: 'invalid_client_metadata',
        error_description: parsed.error.issues.map((issue) => issue.message).join(' '),
      }
    }

    return {
      ...parsed.data,
      client_id: this.oauth.register(parsed.data),
      token_endpoint_auth_method: 'none',
      grant_types: ['authorization_code'],
      response_types: ['code'],
    }
  }

  @Get('api/oauth/authorization')
  details(
    @CurrentPerson() person: Person,
    @Query({ schema: authorization }) query: Authorization,
  ): Promise<AuthorizationDetails> {
    return this.oauth.details(person, query)
  }

  @Post('api/oauth/authorization')
  @HttpCode(200)
  async answer(
    @CurrentPerson() person: Person,
    @Headers('authorization') credentials: string | undefined,
    @Body({ schema: authorizationAnswer }) body: AuthorizationAnswer,
  ): Promise<{ address: string }> {
    refuseApps(credentials, 'An app cannot let another app in. Allow it in the browser.')

    return { address: await this.oauth.answer(person, body) }
  }

  @Public()
  @Post('oauth/token')
  @HttpCode(200)
  @Header('Access-Control-Allow-Origin', '*')
  @Header('Cache-Control', 'no-store')
  async token(@Body() body: unknown, @Res({ passthrough: true }) response: Response) {
    const parsed = tokenRequest.safeParse(body)

    if (!parsed.success || parsed.data.grant_type !== 'authorization_code') {
      response.status(400)

      return { error: 'unsupported_grant_type' }
    }

    const tokens = await this.oauth.exchange(parsed.data)

    if (!tokens) {
      response.status(400)

      return {
        error: 'invalid_grant',
        error_description: 'The code was used, has expired or does not match.',
      }
    }

    return { ...tokens, token_type: 'Bearer' }
  }

  @Public()
  @Post('oauth/revoke')
  @HttpCode(200)
  @Header('Access-Control-Allow-Origin', '*')
  @Header('Cache-Control', 'no-store')
  async revoke(@Body() body: unknown, @Res({ passthrough: true }) response: Response) {
    const { data } = revocationRequest.safeParse(body)

    if (!data) {
      response.status(400)

      return { error: 'invalid_request', error_description: 'Send the token to end.' }
    }

    await this.connections.revoke(data.token)

    return {}
  }
}
