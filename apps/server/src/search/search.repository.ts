import { Inject, Injectable } from '@nestjs/common'
import { sql } from 'kysely'

import { HIT_END, HIT_START, MARKDOWN_LINK, MOST_SEARCH_RESULTS } from '../constants.js'
import { DB, type Db } from '../db/database.js'
import type { SearchHit, SearchQuery } from './search.schemas.js'

export type SearchScope = { ownerId: string; readerId?: string }
export type FoundText = Omit<SearchHit, 'snippet'> & { snippet: string }

@Injectable()
export class SearchRepository {
  constructor(@Inject(DB) private readonly db: Db) {}

  async search(
    { ownerId, readerId }: SearchScope,
    words: string,
    { kind, collectionId }: Omit<SearchQuery, 'q'>,
  ): Promise<FoundText[]> {
    const allowed = (level: string) =>
      readerId ? sql`${sql.raw(level)}(item.id, ${readerId}::uuid) <> 'none'` : sql`true`
    const within = collectionId ? sql`item.collection_id = ${collectionId}::uuid` : sql`true`
    const options = `StartSel=${HIT_START}, StopSel=${HIT_END}, MaxWords=32, MinWords=16`

    const found = await sql<FoundText>`
      with wanted as (select to_tsquery('english', ${words}) as query),
      matches as (
        select 'page' as kind, item.id, null as artefact_kind, item.title, item.collection_id,
          item.edited_at, left(item.body, 250000) as body, ts_rank(item.search, wanted.query) as rank
        from pages item, wanted
        where item.owner_id = ${ownerId} and item.search @@ wanted.query
          and ${kind !== 'artefacts'} and ${allowed('page_level')} and ${within}
        union all
        select 'artefact', item.id, item.kind, item.title, item.collection_id, item.updated_at, texts.body,
          ts_rank(setweight(to_tsvector('english', item.title), 'A') || texts.search, wanted.query)
        from artefacts item join artefact_texts texts on texts.artefact_id = item.id, wanted
        where item.owner_id = ${ownerId}
          and (texts.search @@ wanted.query
            or (setweight(to_tsvector('english', item.title), 'A') || texts.search) @@ wanted.query)
          and ${kind !== 'pages'} and ${allowed('artefact_level')} and ${within}
        order by rank desc, edited_at desc
        limit ${MOST_SEARCH_RESULTS}
      )
      select matches.kind, matches.id, matches.artefact_kind, matches.title, matches.collection_id,
        collections.name as collection_name, matches.edited_at,
        ts_headline('english', regexp_replace(matches.body, ${MARKDOWN_LINK}, '\\1', 'g'), wanted.query, ${options}) as snippet
      from wanted, matches left join collections on collections.id = matches.collection_id
      order by matches.rank desc, matches.edited_at desc`.execute(this.db)

    return found.rows
  }
}
