import {
  Body,
  Controller,
  Get,
  HttpCode,
  Inject,
  Param,
  ParseUUIDPipe,
  Post,
  Query,
  Res,
} from '@nestjs/common'
import type { Response } from 'express'

import { CurrentPerson, type Person } from '../auth/actor.js'
import { ArtefactViews } from '../rendering/artefact-views.js'
import {
  type Suggestion,
  type SuggestionDecision,
  suggestionDecision,
  type SuggestionTarget,
  suggestionTarget,
} from './suggestions.schemas.js'
import { SuggestionsService } from './suggestions.service.js'

@Controller('api/suggestions')
export class SuggestionsController {
  constructor(
    @Inject(SuggestionsService) private readonly suggestions: SuggestionsService,
    @Inject(ArtefactViews) private readonly views: ArtefactViews,
  ) {}

  @Get(':id/proposed')
  page(
    @CurrentPerson() person: Person,
    @Param('id', ParseUUIDPipe) id: string,
  ): Promise<{ title: string; body: string }> {
    return this.suggestions.page(person, id)
  }

  @Get(':id/proposed/*path')
  async view(
    @CurrentPerson() actor: Person,
    @Param('id', ParseUUIDPipe) id: string,
    @Param('path') path: string[],
    @Query() query: unknown,
    @Res() response: Response,
  ): Promise<void> {
    await this.views.sendProposed(response, {
      actor,
      path,
      query,
      ...(await this.suggestions.artefact(actor, id)),
    })
  }

  @Get(':kind/:id')
  list(
    @CurrentPerson() person: Person,
    @Param('kind', { schema: suggestionTarget }) kind: SuggestionTarget['kind'],
    @Param('id', ParseUUIDPipe) id: string,
  ): Promise<Suggestion[]> {
    return this.suggestions.list(person, { kind, id })
  }

  @Post(':id/decision')
  @HttpCode(204)
  decide(
    @CurrentPerson() person: Person,
    @Param('id', ParseUUIDPipe) id: string,
    @Body({ schema: suggestionDecision }) body: SuggestionDecision,
  ): Promise<void> {
    return this.suggestions.decide(person, id, body)
  }
}
