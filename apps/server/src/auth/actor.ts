import { createParamDecorator, type ExecutionContext, SetMetadata } from '@nestjs/common'
import type { Request } from 'express'

import { signInRequired } from '../common/problem.js'

export type Person = { kind: 'person'; ownerId: string; name: string }

export type Reader = { kind: 'group' | 'chat'; id: string }

export type Agent = {
  kind: 'agent'
  ownerId: string
  name: string
  connectionId: string
  reader: Reader | null
  chatId: string | null
  isMycelium?: boolean
}

export type Actor = Person | Agent

export function groupOf(actor: Actor): string | null {
  return actor.kind === 'agent' && actor.reader?.kind === 'group' ? actor.reader.id : null
}

export function chatOf(actor: Actor): { connectionId: string | null; chatId: string | null } {
  const { connectionId = null, chatId = null } = actor.kind === 'agent' ? actor : {}

  return { connectionId, chatId }
}

export type RequestWithPerson = Request & { person?: Person }

export const IS_PUBLIC = 'IS_PUBLIC'

export const Public = () => SetMetadata(IS_PUBLIC, true)

export const CurrentPerson = createParamDecorator((_: unknown, context: ExecutionContext): Person => {
  const person = context.switchToHttp().getRequest<RequestWithPerson>().person

  if (!person) {
    throw signInRequired()
  }

  return person
})
