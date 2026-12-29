import { Inject, Injectable } from '@nestjs/common'

import { AccessService } from '../access/access.service.js'
import { ArtefactsService } from '../artefacts/artefacts.service.js'
import type { Actor, Person } from '../auth/actor.js'
import { CLOCK, type Clock } from '../common/clock.js'
import { conflict, notFound } from '../common/problem.js'
import { EventsService } from '../events/events.service.js'
import { PagesService } from '../pages/pages.service.js'
import { type SuggestionRow, SuggestionsRepository } from './suggestions.repository.js'
import type { Suggestion, SuggestionDecision, SuggestionTarget } from './suggestions.schemas.js'

@Injectable()
export class SuggestionsService {
  constructor(
    @Inject(SuggestionsRepository) private readonly suggestions: SuggestionsRepository,
    @Inject(ArtefactsService) private readonly artefacts: ArtefactsService,
    @Inject(PagesService) private readonly pages: PagesService,
    @Inject(AccessService) private readonly access: AccessService,
    @Inject(EventsService) private readonly events: EventsService,
    @Inject(CLOCK) private readonly clock: Clock,
  ) {}

  async list(actor: Actor, target: SuggestionTarget): Promise<Suggestion[]> {
    await this.access.require(actor, target, 'view')

    const rows = await this.suggestions.listOpen(target)

    return rows.map((row) => ({
      id: row.id,
      target,
      baseVersion: row.baseVersion,
      reason: row.reason,
      authorKind: row.authorKind,
      authorName: row.authorName,
      state: row.state,
      createdAt: row.createdAt,
    }))
  }

  async artefact(person: Person, id: string): Promise<{ id: string; version: { proposed: string } }> {
    const { artefactId, sha256 } = await this.found(person, id)

    if (!artefactId || !sha256) {
      throw notFound('That content')
    }

    return { id: artefactId, version: { proposed: sha256 } }
  }

  async page(person: Person, id: string): Promise<{ title: string; body: string }> {
    const suggestion = await this.found(person, id)

    if (!suggestion.pageId || suggestion.body === null) {
      throw notFound('That page')
    }

    return this.pages.proposed(person, suggestion.pageId, {
      title: suggestion.title,
      body: suggestion.body,
      baseVersion: suggestion.baseVersion,
    })
  }

  async decide(person: Person, id: string, { decision }: SuggestionDecision): Promise<void> {
    const suggestion = await this.found(person, id)

    if (suggestion.state !== 'requested') {
      throw conflict('already_decided', 'This suggestion was already answered.')
    }

    if (decision === 'accept' && suggestion.artefactId && suggestion.sha256) {
      await this.artefacts.accept(person, suggestion.artefactId, {
        sha256: suggestion.sha256,
        baseVersion: suggestion.baseVersion,
        author: { authorKind: suggestion.authorKind, authorName: suggestion.authorName },
      })
    }

    if (decision === 'accept' && suggestion.pageId && suggestion.body !== null) {
      await this.pages.accept(person, suggestion.pageId, {
        title: suggestion.title,
        body: suggestion.body,
        baseVersion: suggestion.baseVersion,
        author: { authorKind: suggestion.authorKind, authorName: suggestion.authorName },
      })
    }

    await this.suggestions.decide(id, decision === 'accept' ? 'accepted' : 'declined', this.clock.now())
    this.events.announce(person.ownerId, {
      type: 'suggestions',
      id: suggestion.artefactId ?? suggestion.pageId ?? id,
    })
  }

  private async found(person: Person, id: string): Promise<SuggestionRow> {
    const suggestion = await this.suggestions.find(person.ownerId, id)

    if (!suggestion) {
      throw notFound('That suggestion')
    }

    return suggestion
  }
}
