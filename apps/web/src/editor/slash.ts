import type { EditorState } from 'prosemirror-state'

export type Slash = { from: number; to: number; query: string }

export function slashIn({ selection }: EditorState): Slash | undefined {
  const { $from, empty } = selection

  if (!empty || !$from.parent.isTextblock || $from.parent.type.spec.code) {
    return undefined
  }

  const before = $from.parent.textBetween(0, $from.parentOffset, undefined, '\ufffc')
  const query = /(?:^|\s)\/([\p{L}\p{N} -]{0,30})$/u.exec(before)?.[1]

  return query === undefined
    ? undefined
    : { from: $from.pos - query.length - 1, to: $from.pos, query: query.toLowerCase() }
}
