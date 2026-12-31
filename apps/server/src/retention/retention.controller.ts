import { Body, Controller, Get, HttpCode, Inject, Param, ParseUUIDPipe, Put, Query } from '@nestjs/common'

import { CurrentPerson, type Person } from '../auth/actor.js'
import {
  type GeneralChange,
  generalChange,
  type ItemChange,
  itemChange,
  type RuleCount,
  type RuleQuery,
  ruleQuery,
} from './retention.schemas.js'
import { RetentionService } from './retention.service.js'

@Controller('api')
export class RetentionController {
  constructor(@Inject(RetentionService) private readonly retention: RetentionService) {}

  @Get('settings/versions-to-keep/older')
  generalOlder(
    @CurrentPerson() person: Person,
    @Query({ schema: ruleQuery }) query: RuleQuery,
  ): Promise<RuleCount> {
    return this.retention.olderForGeneral(person, query.rule)
  }

  @Put('settings/versions-to-keep')
  @HttpCode(204)
  setGeneral(
    @CurrentPerson() person: Person,
    @Body({ schema: generalChange }) body: GeneralChange,
  ): Promise<void> {
    return this.retention.setGeneral(person, body)
  }

  @Get('artefacts/:id/versions-to-keep/older')
  artefactOlder(
    @CurrentPerson() person: Person,
    @Param('id', ParseUUIDPipe) id: string,
    @Query({ schema: ruleQuery }) query: RuleQuery,
  ): Promise<RuleCount> {
    return this.retention.olderForItem(person, 'artefact', id, query.rule)
  }

  @Put('artefacts/:id/versions-to-keep')
  @HttpCode(204)
  setArtefact(
    @CurrentPerson() person: Person,
    @Param('id', ParseUUIDPipe) id: string,
    @Body({ schema: itemChange }) body: ItemChange,
  ): Promise<void> {
    return this.retention.setOwn(person, 'artefact', id, body)
  }

  @Get('pages/:id/versions-to-keep/older')
  pageOlder(
    @CurrentPerson() person: Person,
    @Param('id', ParseUUIDPipe) id: string,
    @Query({ schema: ruleQuery }) query: RuleQuery,
  ): Promise<RuleCount> {
    return this.retention.olderForItem(person, 'page', id, query.rule)
  }

  @Put('pages/:id/versions-to-keep')
  @HttpCode(204)
  setPage(
    @CurrentPerson() person: Person,
    @Param('id', ParseUUIDPipe) id: string,
    @Body({ schema: itemChange }) body: ItemChange,
  ): Promise<void> {
    return this.retention.setOwn(person, 'page', id, body)
  }
}
