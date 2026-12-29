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
  type Collection,
  type CollectionChange,
  collectionChange,
  type NewCollection,
  newCollection,
} from './collections.schemas.js'
import { CollectionsService } from './collections.service.js'

@Controller('api/collections')
export class CollectionsController {
  constructor(@Inject(CollectionsService) private readonly collections: CollectionsService) {}

  @Post()
  create(
    @CurrentPerson() person: Person,
    @Body({ schema: newCollection }) body: NewCollection,
  ): Promise<Collection> {
    return this.collections.create(person, body)
  }

  @Get()
  list(@CurrentPerson() person: Person): Promise<Collection[]> {
    return this.collections.list(person)
  }

  @Patch(':id')
  update(
    @CurrentPerson() person: Person,
    @Param('id', ParseUUIDPipe) id: string,
    @Body({ schema: collectionChange }) body: CollectionChange,
  ): Promise<Collection> {
    return this.collections.update(person, id, body)
  }

  @Delete(':id')
  @HttpCode(204)
  delete(@CurrentPerson() person: Person, @Param('id', ParseUUIDPipe) id: string): Promise<void> {
    return this.collections.delete(person, id)
  }
}
