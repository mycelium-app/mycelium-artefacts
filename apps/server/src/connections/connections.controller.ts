import {
  Body,
  Controller,
  Delete,
  Get,
  Headers,
  HttpCode,
  Inject,
  Param,
  ParseUUIDPipe,
  Post,
  Put,
} from '@nestjs/common'

import { CurrentPerson, type Person, Public } from '../auth/actor.js'
import { bearerOf } from '../auth/credentials.js'
import {
  type AppGroups,
  appGroups,
  type Connection,
  type GroupMatch,
  groupMatch,
  type NewConnection,
  newConnection,
} from './connections.schemas.js'
import { ConnectionsService } from './connections.service.js'

@Controller('api')
export class ConnectionsController {
  constructor(@Inject(ConnectionsService) private readonly connections: ConnectionsService) {}

  @Post('connections')
  create(
    @CurrentPerson() person: Person,
    @Body({ schema: newConnection }) body: NewConnection,
  ): Promise<Connection & { token: string | null }> {
    return this.connections.create(person.ownerId, body)
  }

  @Get('connections')
  list(@CurrentPerson() person: Person): Promise<Connection[]> {
    return this.connections.list(person.ownerId)
  }

  @Put('connections/:id/groups/:externalId')
  matchGroup(
    @CurrentPerson() person: Person,
    @Param('id', ParseUUIDPipe) id: string,
    @Param('externalId') externalId: string,
    @Body({ schema: groupMatch }) body: GroupMatch,
  ): Promise<Connection> {
    return this.connections.matchGroup(person.ownerId, id, externalId, body.groupId)
  }

  @Delete('connections/:id')
  @HttpCode(204)
  delete(@CurrentPerson() person: Person, @Param('id', ParseUUIDPipe) id: string): Promise<void> {
    return this.connections.delete(person.ownerId, id)
  }

  @Public()
  @Put('connected-app/groups')
  replaceGroups(
    @Headers('authorization') authorization: string | undefined,
    @Body({ schema: appGroups }) body: AppGroups,
  ): Promise<Connection> {
    return this.connections.replaceGroups(bearerOf(authorization) ?? '', body)
  }
}
