import { Inject, Injectable } from '@nestjs/common'

import { AccessService } from '../access/access.service.js'
import type { Actor } from '../auth/actor.js'
import { CLOCK, type Clock } from '../common/clock.js'
import { notFound } from '../common/problem.js'
import { EventsService } from '../events/events.service.js'
import { CommentsRepository } from './comments.repository.js'
import type { Comment, CommentChange, CommentTarget, NewComment } from './comments.schemas.js'

@Injectable()
export class CommentsService {
  constructor(
    @Inject(CommentsRepository) private readonly comments: CommentsRepository,
    @Inject(AccessService) private readonly access: AccessService,
    @Inject(EventsService) private readonly events: EventsService,
    @Inject(CLOCK) private readonly clock: Clock,
  ) {}

  async create(
    actor: Actor,
    target: CommentTarget,
    { body, parentId, anchor }: NewComment,
  ): Promise<Comment> {
    await this.access.require(actor, target, 'suggest')

    const [parent] = parentId ? await this.comments.list(target, { id: parentId }) : []

    if (parentId && !parent) {
      throw notFound('The comment you are replying to')
    }

    const comment = await this.comments.create(target, {
      body,
      parentId: parent ? (parent.parentId ?? parent.id) : null,
      anchor: anchor && !parent ? JSON.stringify(anchor) : null,
      authorKind: actor.kind,
      authorName: actor.name,
      createdAt: this.clock.now(),
    })
    this.events.announce(actor.ownerId, { type: 'comments', id: target.id })

    return comment
  }

  async list(actor: Actor, target: CommentTarget): Promise<Comment[]> {
    await this.access.require(actor, target, 'view')

    return this.comments.list(target)
  }

  async update(actor: Actor, target: CommentTarget, id: string, change: CommentChange): Promise<Comment> {
    await this.access.require(actor, target, 'suggest')

    const comment = await this.comments.update(target, id, change)

    if (!comment) {
      throw notFound('That comment')
    }

    this.events.announce(actor.ownerId, { type: 'comments', id: target.id })

    return comment
  }
}
