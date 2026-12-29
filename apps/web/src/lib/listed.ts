import type { Item } from '../screens/ItemList.svelte'
import { addressOf } from './actions.svelte'
import { KINDS } from './kinds'
import { iconOf, type IconName } from './ui/icons'
import type { Artefact, Collection, PageSummary } from './wire'

export function collectionIcon({ icon, builtin }: Collection): IconName {
  return iconOf(icon, builtin === 'instructions' ? 'bullets' : 'notebook')
}

export const listed = {
  artefact: ({ id, kind, title, updatedAt }: Artefact): Item => ({
    id,
    path: addressOf.artefact(id),
    icon: KINDS[kind].icon,
    title,
    editedAt: updatedAt,
  }),
  page: ({ id, title, editedAt }: PageSummary): Item => ({
    id,
    path: addressOf.page(id),
    icon: 'page',
    title,
    editedAt,
  }),
  collection: (collection: Collection): Item => ({
    id: collection.id,
    path: addressOf.collection(collection.id),
    icon: collectionIcon(collection),
    colour: collection.colour,
    title: collection.name,
  }),
}
