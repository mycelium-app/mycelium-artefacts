import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  Inject,
  Param,
  ParseUUIDPipe,
  Post,
  Put,
} from '@nestjs/common'

import { CurrentPerson, type Person, type Reader } from '../auth/actor.js'
import {
  type Access,
  type AccessRequest,
  type Decision,
  decision,
  type LevelChange,
  levelChange,
  readerKind,
  type TargetKind,
  targetKind,
} from './access.schemas.js'
import { AccessService } from './access.service.js'

@Controller('api')
export class AccessController {
  constructor(@Inject(AccessService) private readonly access: AccessService) {}

  @Get('access/:kind/:id')
  get(
    @CurrentPerson() person: Person,
    @Param('kind', { schema: targetKind }) kind: TargetKind,
    @Param('id', ParseUUIDPipe) id: string,
  ): Promise<Access> {
    return this.access.get(person, { kind, id })
  }

  @Put('access/:kind/:id/:readerKind/:readerId')
  setLevel(
    @CurrentPerson() person: Person,
    @Param('kind', { schema: targetKind }) kind: TargetKind,
    @Param('id', ParseUUIDPipe) id: string,
    @Param('readerKind', { schema: readerKind }) reader: Reader['kind'],
    @Param('readerId', ParseUUIDPipe) readerId: string,
    @Body({ schema: levelChange }) body: LevelChange,
  ): Promise<Access> {
    return this.access.setLevel(person, { kind, id }, { kind: reader, id: readerId }, body.level)
  }

  @Delete('access/:kind/:id')
  followCollection(
    @CurrentPerson() person: Person,
    @Param('kind', { schema: targetKind }) kind: TargetKind,
    @Param('id', ParseUUIDPipe) id: string,
  ): Promise<Access> {
    return this.access.followCollection(person, { kind, id })
  }

  @Get('access-requests')
  requests(@CurrentPerson() person: Person): Promise<AccessRequest[]> {
    return this.access.openRequests(person)
  }

  @Post('access-requests/:id/decision')
  @HttpCode(204)
  decide(
    @CurrentPerson() person: Person,
    @Param('id', ParseUUIDPipe) id: string,
    @Body({ schema: decision }) body: Decision,
  ): Promise<void> {
    return this.access.decide(person, id, body)
  }
}
