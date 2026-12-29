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
  Query,
} from '@nestjs/common'

import { CurrentPerson, type Person } from '../auth/actor.js'
import type { Group } from './groups.repository.js'
import {
  type ChangeGroup,
  changeGroup,
  type GroupRemoval,
  groupRemoval,
  type NewGroup,
  newGroup,
} from './groups.schemas.js'
import { GroupsService } from './groups.service.js'

@Controller('api/groups')
export class GroupsController {
  constructor(@Inject(GroupsService) private readonly groups: GroupsService) {}

  @Post()
  create(@CurrentPerson() person: Person, @Body({ schema: newGroup }) body: NewGroup): Promise<Group> {
    return this.groups.create(person.ownerId, body)
  }

  @Get()
  list(@CurrentPerson() person: Person): Promise<Group[]> {
    return this.groups.list(person.ownerId)
  }

  @Patch(':id')
  update(
    @CurrentPerson() person: Person,
    @Param('id', ParseUUIDPipe) id: string,
    @Body({ schema: changeGroup }) body: ChangeGroup,
  ): Promise<Group> {
    return this.groups.update(person.ownerId, id, body)
  }

  @Delete(':id')
  @HttpCode(204)
  delete(
    @CurrentPerson() person: Person,
    @Param('id', ParseUUIDPipe) id: string,
    @Query({ schema: groupRemoval }) query: GroupRemoval,
  ): Promise<void> {
    return this.groups.delete(person.ownerId, id, query.moveTo)
  }
}
