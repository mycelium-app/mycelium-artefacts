import { Inject, Injectable } from '@nestjs/common'
import type { Insertable } from 'kysely'

import { DB, type Db } from '../db/database.js'
import type { Database } from '../db/schema.js'
import type { Comment, CommentTarget } from './comments.schemas.js'

const COLUMNS = [
  'id',
  'parentId',
  'body',
  'anchor',
  'resolved',
  'authorKind',
  'authorName',
  'createdAt',
] as const
const COLUMN = { artefact: 'artefactId', page: 'pageId' } as const

@Injectable()
export class CommentsRepository {
  constructor(@Inject(DB) private readonly db: Db) {}

  create(
    target: CommentTarget,
    comment: Omit<Insertable<Database['comments']>, 'artefactId' | 'pageId'>,
  ): Promise<Comment> {
    return this.db
      .insertInto('comments')
      .values({ ...comment, artefactId: null, pageId: null, [COLUMN[target.kind]]: target.id })
      .returning(COLUMNS)
      .executeTakeFirstOrThrow()
  }

  list(target: CommentTarget, filter: { id?: string } = {}): Promise<Comment[]> {
    return this.db
      .selectFrom('comments')
      .select(COLUMNS)
      .where(COLUMN[target.kind], '=', target.id)
      .$if(filter.id !== undefined, (query) => query.where('id', '=', filter.id ?? ''))
      .orderBy('createdAt')
      .orderBy('id')
      .execute()
  }

  update(target: CommentTarget, id: string, change: { resolved: boolean }): Promise<Comment | undefined> {
    return this.db
      .updateTable('comments')
      .set(change)
      .where('id', '=', id)
      .where(COLUMN[target.kind], '=', target.id)
      .where('parentId', 'is', null)
      .returning(COLUMNS)
      .executeTakeFirst()
  }
}
