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
  Res,
} from '@nestjs/common'
import type { Response } from 'express'

import { CurrentPerson, type Person } from '../auth/actor.js'
import { type ImportStatus, type TokenImport, tokenImport } from './imports.schemas.js'
import { ImportsService } from './imports.service.js'

@Controller('api/import')
export class ImportsController {
  constructor(@Inject(ImportsService) private readonly imports: ImportsService) {}

  @Post('sign-in')
  @HttpCode(200)
  signIn(@CurrentPerson() person: Person): Promise<ImportStatus> {
    return this.imports.signIn(person)
  }

  @Post()
  @HttpCode(202)
  start(@CurrentPerson() person: Person): ImportStatus {
    return this.imports.start(person)
  }

  @Post('mycelium')
  @HttpCode(202)
  startWith(
    @CurrentPerson() person: Person,
    @Body({ schema: tokenImport }) { token }: TokenImport,
  ): ImportStatus {
    return this.imports.startWith(person, token)
  }

  @Get()
  status(@CurrentPerson() person: Person): ImportStatus {
    return this.imports.status(person)
  }

  @Get('files/:id')
  async download(
    @CurrentPerson() person: Person,
    @Param('id', ParseUUIDPipe) id: string,
    @Res() response: Response,
  ): Promise<void> {
    const { title, mediaType, body } = await this.imports.download(person, id)

    response
      .attachment(title)
      .set({
        'Content-Type': mediaType,
        'X-Content-Type-Options': 'nosniff',
        'Content-Security-Policy': 'sandbox',
      })
      .send(body)
  }

  @Delete()
  @HttpCode(204)
  stop(@CurrentPerson() person: Person): Promise<void> {
    return this.imports.stop(person)
  }
}
