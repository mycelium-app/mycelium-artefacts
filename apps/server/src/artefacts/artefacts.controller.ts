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
  Put,
  Query,
  Req,
  Res,
} from '@nestjs/common'
import type { Request, Response } from 'express'

import { CurrentPerson, type Person } from '../auth/actor.js'
import { uploadOf } from '../common/upload.js'
import { ArtefactViews } from '../rendering/artefact-views.js'
import {
  type Artefact,
  type ArtefactChange,
  artefactChange,
  type ArtefactVersion,
  type DataEntry,
  dataKey,
  type DataValue,
  dataValue,
  type NewArtefact,
  newArtefact,
  type NewVersion,
  newVersion,
  type Saved,
  type UploadedArtefact,
  uploadedArtefact,
  versionNumber,
} from './artefacts.schemas.js'
import { ArtefactsService } from './artefacts.service.js'

@Controller('api/artefacts')
export class ArtefactsController {
  constructor(
    @Inject(ArtefactsService) private readonly artefacts: ArtefactsService,
    @Inject(ArtefactViews) private readonly views: ArtefactViews,
  ) {}

  @Post()
  create(
    @CurrentPerson() person: Person,
    @Body({ schema: newArtefact }) { content, ...body }: NewArtefact,
  ): Promise<Artefact> {
    return this.artefacts.create(person, {
      ...body,
      content: content === undefined ? undefined : Buffer.from(content),
    })
  }

  @Post('upload')
  async upload(
    @CurrentPerson() person: Person,
    @Query({ schema: uploadedArtefact }) query: UploadedArtefact,
    @Req() request: Request,
  ): Promise<Artefact> {
    return this.artefacts.create(person, { ...query, content: await uploadOf(request) })
  }

  @Get()
  list(@CurrentPerson() person: Person): Promise<Artefact[]> {
    return this.artefacts.list(person)
  }

  @Get(':id')
  get(@CurrentPerson() person: Person, @Param('id', ParseUUIDPipe) id: string): Promise<Artefact> {
    return this.artefacts.get(person, id)
  }

  @Patch(':id')
  update(
    @CurrentPerson() person: Person,
    @Param('id', ParseUUIDPipe) id: string,
    @Body({ schema: artefactChange }) body: ArtefactChange,
  ): Promise<Artefact> {
    return this.artefacts.update(person, id, body)
  }

  @Delete(':id')
  @HttpCode(204)
  delete(@CurrentPerson() person: Person, @Param('id', ParseUUIDPipe) id: string): Promise<void> {
    return this.artefacts.delete(person, id)
  }

  @Post(':id/versions')
  async save(
    @CurrentPerson() person: Person,
    @Param('id', ParseUUIDPipe) id: string,
    @Query({ schema: newVersion }) query: NewVersion,
    @Req() request: Request,
  ): Promise<Saved> {
    return this.artefacts.save(person, id, await uploadOf(request), query)
  }

  @Get(':id/versions')
  versions(
    @CurrentPerson() person: Person,
    @Param('id', ParseUUIDPipe) id: string,
  ): Promise<ArtefactVersion[]> {
    return this.artefacts.versions(person, id)
  }

  @Get(':id/versions/latest/*path')
  async latest(
    @CurrentPerson() actor: Person,
    @Param('id', ParseUUIDPipe) id: string,
    @Req() request: Request,
    @Res() response: Response,
  ): Promise<void> {
    const { latestVersion } = await this.artefacts.get(actor, id)
    response
      .set('Cache-Control', 'no-store')
      .redirect(request.originalUrl.replace('/versions/latest/', `/versions/${latestVersion}/`))
  }

  @Get(':id/versions/:version/*path')
  view(
    @CurrentPerson() actor: Person,
    @Param('id', ParseUUIDPipe) id: string,
    @Param('version', { schema: versionNumber }) version: number,
    @Param('path') path: string[],
    @Query() query: unknown,
    @Res() response: Response,
  ): Promise<void> {
    return this.views.send(response, { actor, id, version, path, query })
  }

  @Post(':id/versions/:version/restore')
  restore(
    @CurrentPerson() person: Person,
    @Param('id', ParseUUIDPipe) id: string,
    @Param('version', { schema: versionNumber }) version: number,
  ): Promise<Saved> {
    return this.artefacts.restore(person, id, version)
  }

  @Put(':id/data/:key')
  putData(
    @CurrentPerson() person: Person,
    @Param('id', ParseUUIDPipe) id: string,
    @Param('key', { schema: dataKey }) key: string,
    @Body({ schema: dataValue }) body: DataValue,
  ): Promise<DataEntry> {
    return this.artefacts.putData(person, id, key, body.value)
  }

  @Get(':id/data')
  listData(@CurrentPerson() person: Person, @Param('id', ParseUUIDPipe) id: string): Promise<DataEntry[]> {
    return this.artefacts.listData(person, id)
  }
}
