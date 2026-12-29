export type Item = { [field: string]: unknown; id: string; type: string }
export type DesignPage = { [field: string]: unknown; id: string; items: Item[] }
export type Design = { [field: string]: unknown; pages: DesignPage[] }

export const itemsOf = (from: Design) => from.pages.flatMap((each) => each.items)

export function nextId(from: Design, prefix: string): string {
  const pattern = new RegExp(`^${prefix}(\\d+)$`)
  const numbers = [...itemsOf(from), ...from.pages].map((each) => Number(pattern.exec(each.id)?.[1] ?? 0))

  return `${prefix}${Math.max(0, ...numbers) + 1}`
}

const same = (left: unknown, right: unknown) => JSON.stringify(left) === JSON.stringify(right)

function changedFields(base: Record<string, unknown>, ours: Record<string, unknown>) {
  const names = [...new Set([...Object.keys(base), ...Object.keys(ours)])].filter(
    (name) => !same(base[name], ours[name]),
  )

  return Object.fromEntries(names.map((name) => [name, ours[name]]))
}

function mergedOrder(base: Item[], ours: Item[], merged: Item[]): Item[] {
  const shared = new Set(base.map((each) => each.id).filter((id) => ours.some((other) => other.id === id)))
  const orderOf = (items: Item[]) => items.map((each) => each.id).filter((id) => shared.has(id))

  if (same(orderOf(base), orderOf(ours))) {
    return merged
  }

  const known = new Set(ours.map((each) => each.id))
  const ordered = ours.flatMap((each) => merged.filter((candidate) => candidate.id === each.id))

  merged.forEach((candidate, index) => {
    if (!known.has(candidate.id)) {
      const below = merged[index - 1]
      const position = below ? ordered.findIndex((each) => each.id === below.id) + 1 : 0
      ordered.splice(position, 0, candidate)
    }
  })

  return ordered
}

export function merge(base: Design, ours: Design, theirs: Design): Design {
  const baseItems = new Map(itemsOf(base).map((each) => [each.id, each]))
  const ourItems = new Map(itemsOf(ours).map((each) => [each.id, each]))
  const basePages = new Map(base.pages.map((each) => [each.id, each]))
  const ourPages = new Map(ours.pages.map((each) => [each.id, each]))
  const theirIds = new Set(theirs.pages.map((each) => each.id))

  const pages = [
    ...theirs.pages,
    ...ours.pages
      .filter((each) => !basePages.has(each.id) && !theirIds.has(each.id))
      .map((each) => ({ ...each, items: [] })),
  ]
  let merged: Design = {
    ...theirs,
    pages: pages
      .map((each) => {
        const { items: _base, ...baseFields } = basePages.get(each.id) ?? { items: [] }
        const { items: _ours, ...ourFields } = ourPages.get(each.id) ?? { ...baseFields, items: [] }

        return {
          ...each,
          ...changedFields(baseFields, ourFields),
          items: each.items
            .filter((candidate) => !baseItems.has(candidate.id) || ourItems.has(candidate.id))
            .map((candidate) => {
              const before = baseItems.get(candidate.id)
              const mine = ourItems.get(candidate.id)

              return before && mine ? { ...candidate, ...changedFields(before, mine) } : candidate
            }),
        }
      })
      .filter((each) => each.items.length > 0 || !basePages.has(each.id) || ourPages.has(each.id)),
  }

  for (const ourPage of ours.pages) {
    for (const added of ourPage.items.filter((each) => !baseItems.has(each.id))) {
      const taken = itemsOf(merged).some((each) => each.id === added.id)
      const prefix = /^\D*/.exec(added.id)?.[0] || 'i'
      const named = taken ? { ...added, id: nextId(merged, prefix) } : added
      const target = merged.pages.find((each) => each.id === ourPage.id) ?? merged.pages[0]

      merged = target
        ? {
            ...merged,
            pages: merged.pages.map((each) =>
              each === target ? { ...each, items: [...each.items, named] } : each,
            ),
          }
        : { ...merged, pages: [{ ...ourPage, items: [named] }] }
    }
  }

  return {
    ...merged,
    pages: merged.pages.map((each) => {
      const before = basePages.get(each.id)
      const mine = ourPages.get(each.id)

      return before && mine ? { ...each, items: mergedOrder(before.items, mine.items, each.items) } : each
    }),
  }
}
