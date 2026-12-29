import { Inject, Injectable } from '@nestjs/common'

import type { Actor } from '../auth/actor.js'
import { HIT_END, HIT_START } from '../constants.js'
import { SearchRepository } from './search.repository.js'
import type { SearchHit, SearchQuery, SnippetPart } from './search.schemas.js'

function snippetOf(marked: string): SnippetPart[] {
  const plain = marked
    .replace(/!?\[([^\]]*)\]\([^)]*\)/g, '$1')
    .replace(/^[>\s]*(#{1,6}|[-*+]|\d+\.)?\s*(\[[ xX]\]|\[![A-Z]+\])?/gm, ' ')
    .replace(/[*`~|\\]+/g, '')
    .replace(/\s+/g, ' ')
    .trim()

  return plain
    .split(HIT_START)
    .flatMap((part, index) => {
      const [hit = '', rest = ''] = index === 0 ? ['', part] : part.split(HIT_END)

      return [
        { text: hit, isHit: true },
        { text: rest, isHit: false },
      ]
    })
    .filter((part) => part.text !== '')
}

@Injectable()
export class SearchService {
  constructor(@Inject(SearchRepository) private readonly repository: SearchRepository) {}

  async search(actor: Actor, { q, ...filter }: SearchQuery): Promise<SearchHit[]> {
    const words = q.match(/[\p{L}\p{N}]+/gu) ?? []

    if (words.length === 0 || (actor.kind === 'agent' && !actor.reader)) {
      return []
    }

    const scope =
      actor.kind === 'agent' && actor.reader
        ? { ownerId: actor.ownerId, readerId: actor.reader.id }
        : { ownerId: actor.ownerId }
    const query = actor.kind === 'agent' ? words.join(' | ') : `${words.join(' & ')}:*`
    const found = await this.repository.search(scope, query, filter)

    return found.map((hit) => ({ ...hit, snippet: snippetOf(hit.snippet) }))
  }
}
