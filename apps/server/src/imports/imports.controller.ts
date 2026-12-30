import { Body, Controller, Delete, Get, HttpCode, Inject, Post } from '@nestjs/common'

import { CurrentPerson, type Person } from '../auth/actor.js'
import { type ImportStatus, type TokenImport, tokenImport } from './imports.schemas.js'
import { ImportsService } from './imports.service.js'

@Controller('api/import')
export class ImportsController {
  constructor(@Inject(ImportsService) private readonly imports: ImportsService) {}

  @Post('mycelium')
  @HttpCode(202)
  start(
    @CurrentPerson() person: Person,
    @Body({ schema: tokenImport }) { token }: TokenImport,
  ): ImportStatus {
    return this.imports.start(person, token)
  }

  @Get()
  status(@CurrentPerson() person: Person): ImportStatus {
    return this.imports.status(person)
  }

  @Delete()
  @HttpCode(204)
  stop(@CurrentPerson() person: Person): Promise<void> {
    return this.imports.stop(person)
  }
}
