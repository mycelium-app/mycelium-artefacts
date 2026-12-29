import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  Inject,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
} from '@nestjs/common'

import { CurrentPerson, type Person } from '../auth/actor.js'
import {
  type NewPage,
  newPage,
  type Page,
  type PageChange,
  pageChange,
  type PageSummary,
  type PageVersion,
  pageVersionNumber,
} from './pages.schemas.js'
import { PagesService } from './pages.service.js'

@Controller('api/pages')
export class PagesController {
  constructor(@Inject(PagesService) private readonly pages: PagesService) {}

  @Post()
  create(@CurrentPerson() person: Person, @Body({ schema: newPage }) body: NewPage): Promise<Page> {
    return this.pages.create(person, body)
  }

  @Get()
  list(@CurrentPerson() person: Person): Promise<PageSummary[]> {
    return this.pages.list(person)
  }

  @Get(':id')
  get(@CurrentPerson() person: Person, @Param('id', ParseUUIDPipe) id: string): Promise<Page> {
    return this.pages.get(person, id)
  }

  @Patch(':id')
  update(
    @CurrentPerson() person: Person,
    @Param('id', ParseUUIDPipe) id: string,
    @Body({ schema: pageChange }) body: PageChange,
  ): Promise<PageSummary> {
    return this.pages.update(person, id, body)
  }

  @Delete(':id')
  @HttpCode(204)
  delete(@CurrentPerson() person: Person, @Param('id', ParseUUIDPipe) id: string): Promise<void> {
    return this.pages.delete(person, id)
  }

  @Get(':id/versions')
  versions(@CurrentPerson() person: Person, @Param('id', ParseUUIDPipe) id: string): Promise<PageVersion[]> {
    return this.pages.versions(person, id)
  }

  @Get(':id/versions/:version')
  version(
    @CurrentPerson() person: Person,
    @Param('id', ParseUUIDPipe) id: string,
    @Param('version', { schema: pageVersionNumber }) version: number,
  ): Promise<{ title: string; body: string }> {
    return this.pages.version(person, id, version)
  }

  @Post(':id/versions/:version/restore')
  @HttpCode(200)
  restore(
    @CurrentPerson() person: Person,
    @Param('id', ParseUUIDPipe) id: string,
    @Param('version', { schema: pageVersionNumber }) version: number,
  ): Promise<Page> {
    return this.pages.restore(person, id, version)
  }
}
