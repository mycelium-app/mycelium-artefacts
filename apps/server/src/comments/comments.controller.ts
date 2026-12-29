import { Body, Controller, Get, Inject, Param, ParseUUIDPipe, Patch, Post } from '@nestjs/common'

import { CurrentPerson, type Person } from '../auth/actor.js'
import {
  type Comment,
  type CommentChange,
  commentChange,
  type CommentTarget,
  commentTarget,
  type NewComment,
  newComment,
} from './comments.schemas.js'
import { CommentsService } from './comments.service.js'

@Controller('api/comments/:kind/:id')
export class CommentsController {
  constructor(@Inject(CommentsService) private readonly comments: CommentsService) {}

  @Post()
  create(
    @CurrentPerson() person: Person,
    @Param('kind', { schema: commentTarget }) kind: CommentTarget['kind'],
    @Param('id', ParseUUIDPipe) id: string,
    @Body({ schema: newComment }) body: NewComment,
  ): Promise<Comment> {
    return this.comments.create(person, { kind, id }, body)
  }

  @Get()
  list(
    @CurrentPerson() person: Person,
    @Param('kind', { schema: commentTarget }) kind: CommentTarget['kind'],
    @Param('id', ParseUUIDPipe) id: string,
  ): Promise<Comment[]> {
    return this.comments.list(person, { kind, id })
  }

  @Patch(':commentId')
  update(
    @CurrentPerson() person: Person,
    @Param('kind', { schema: commentTarget }) kind: CommentTarget['kind'],
    @Param('id', ParseUUIDPipe) id: string,
    @Param('commentId', ParseUUIDPipe) commentId: string,
    @Body({ schema: commentChange }) body: CommentChange,
  ): Promise<Comment> {
    return this.comments.update(person, { kind, id }, commentId, body)
  }
}
