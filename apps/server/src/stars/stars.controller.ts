import { Controller, Delete, HttpCode, Inject, Param, ParseUUIDPipe, Put } from '@nestjs/common'

import { type TargetKind, targetKind } from '../access/access.schemas.js'
import { CurrentPerson, type Person } from '../auth/actor.js'
import { StarsService } from './stars.service.js'

@Controller('api/stars/:kind/:id')
export class StarsController {
  constructor(@Inject(StarsService) private readonly stars: StarsService) {}

  @Put()
  @HttpCode(204)
  create(
    @CurrentPerson() person: Person,
    @Param('kind', { schema: targetKind }) kind: TargetKind,
    @Param('id', ParseUUIDPipe) id: string,
  ): Promise<void> {
    return this.stars.create(person, { kind, id })
  }

  @Delete()
  @HttpCode(204)
  delete(
    @CurrentPerson() person: Person,
    @Param('kind', { schema: targetKind }) kind: TargetKind,
    @Param('id', ParseUUIDPipe) id: string,
  ): Promise<void> {
    return this.stars.delete(person, { kind, id })
  }
}
