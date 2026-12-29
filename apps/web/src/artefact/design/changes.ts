import { type Design, itemsOf } from '@artefacts/server/artefacts/design-merge'

import { type Artboard, isArtboard, type Item } from './doc'

export type ArtboardChange = {
  id: string
  name: string
  before: Artboard | undefined
  after: Artboard | undefined
}

export function changedArtboards(before: unknown, after: unknown): ArtboardChange[] {
  const boardsOf = (design: unknown) =>
    new Map(
      (itemsOf(design as Design) as unknown as Item[]).filter(isArtboard).map((item) => [item.id, item]),
    )
  const [old, next] = [boardsOf(before), boardsOf(after)]

  return [...new Set([...next.keys(), ...old.keys()])]
    .map((id) => ({
      id,
      name: next.get(id)?.name ?? old.get(id)?.name ?? id,
      before: old.get(id),
      after: next.get(id),
    }))
    .filter(
      (change) =>
        change.before?.html_sha256 !== change.after?.html_sha256 ||
        change.before?.name !== change.after?.name ||
        change.before?.w !== change.after?.w ||
        change.before?.h !== change.after?.h,
    )
}
