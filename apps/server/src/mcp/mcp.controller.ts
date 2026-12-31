import { All, Controller, Inject, Req, Res } from '@nestjs/common'
import type { Request as HttpRequest, Response as HttpResponse } from 'express'

import { Public } from '../auth/actor.js'
import { bearerOf } from '../auth/credentials.js'
import { CONFIG, type Config } from '../config/config.js'
import { ConnectionsService } from '../connections/connections.service.js'
import { MCP_PATH, RESOURCE_METADATA_PATH } from '../constants.js'
import { McpService } from './mcp.service.js'

@Controller()
export class McpController {
  constructor(
    @Inject(McpService) private readonly mcp: McpService,
    @Inject(ConnectionsService) private readonly connections: ConnectionsService,
    @Inject(CONFIG) private readonly config: Config,
  ) {}

  @Public()
  @All(MCP_PATH)
  async answer(@Req() request: HttpRequest, @Res() response: HttpResponse): Promise<void> {
    const token = bearerOf(request.headers.authorization) ?? ''

    response.setHeader(
      'WWW-Authenticate',
      `Bearer resource_metadata="${this.config.origin}${RESOURCE_METADATA_PATH}"`,
    )
    await this.connections.authenticateAgent(token)
    response.removeHeader('WWW-Authenticate')

    const headers = Object.entries(request.headers).flatMap(([name, value]) =>
      typeof value === 'string' && name !== 'content-length' ? [[name, value] as [string, string]] : [],
    )
    const answer = await this.mcp.answer(
      new Request(`${this.config.origin}${request.originalUrl}`, { method: request.method, headers }),
      token,
      request.body,
    )

    response.status(answer.status)
    answer.headers.forEach((value, name) => response.setHeader(name, value))
    response.end(Buffer.from(await answer.arrayBuffer()))
  }
}
