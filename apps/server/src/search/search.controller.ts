import { Controller, Get, Inject, Query } from '@nestjs/common'

import { CurrentPerson, type Person } from '../auth/actor.js'
import { type SearchHit, type SearchQuery, searchQuery } from './search.schemas.js'
import { SearchService } from './search.service.js'

@Controller('api/search')
export class SearchController {
  constructor(@Inject(SearchService) private readonly service: SearchService) {}

  @Get()
  search(
    @CurrentPerson() person: Person,
    @Query({ schema: searchQuery }) query: SearchQuery,
  ): Promise<SearchHit[]> {
    return this.service.search(person, query)
  }
}
