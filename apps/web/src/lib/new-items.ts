import { chooseFile, createArtefact, createPage } from './actions.svelte'
import { dialogs } from './dialogs.svelte'
import { KIND_NAMES, KINDS } from './kinds'
import { library } from './library.svelte'
import { router } from './router.svelte'
import type { MenuItem } from './ui/Menu.svelte'

function collectionOnScreen(): string | null {
  const [, kind, id = ''] = router.path.split('/')
  const collectionId = kind === 'pages' ? library.page(id)?.collectionId : kind === 'collections' ? id : null

  return library.collection(collectionId ?? null) ? (collectionId ?? null) : null
}

export function newItems(): MenuItem[] {
  const collectionId = collectionOnScreen()
  const newPage = () => {
    if (collectionId) {
      void createPage({ collectionId, parentId: null })
    } else {
      dialogs.open({ kind: library.collections?.length ? 'place-page' : 'collection' })
    }
  }

  return [
    { label: 'Page', icon: 'page', run: newPage },
    { label: 'Collection', icon: 'notebook', run: () => dialogs.open({ kind: 'collection' }) },
    'separator',
    ...KIND_NAMES.filter((kind) => kind !== 'file').map((kind) => ({
      label: KINDS[kind].label,
      icon: KINDS[kind].icon,
      run: () => void createArtefact(kind, collectionId),
    })),
    'separator',
    { label: 'Upload a file', icon: 'upload', run: () => chooseFile(collectionId) },
  ]
}
