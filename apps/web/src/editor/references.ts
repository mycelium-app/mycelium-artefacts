import { parseReference, type Reference } from '@artefacts/page-format/references'

import { addressOf } from '../lib/actions.svelte'
import { KINDS } from '../lib/kinds'
import { library } from '../lib/library.svelte'
import { router } from '../lib/router.svelte'
import type { IconName } from '../lib/ui/icons'
import { thumbnailOf, viewOf } from '../lib/views'
import type { ArtefactKind } from '../lib/wire'

export type Shown = {
  title: string
  label: string
  icon: IconName
  href: string | undefined
  kind: ArtefactKind | 'page'
  image: string | undefined
}

export type References = (reference: Reference) => Shown | undefined

export const appReferences: References = ({ kind, target, artboard }) => {
  if (kind === 'page') {
    const page = library.page(target)

    return (
      page && {
        title: page.title,
        label: 'Page',
        icon: 'page',
        href: router.to(addressOf.page(target)),
        kind: 'page',
        image: undefined,
      }
    )
  }

  const artefact = library.artefact(target)

  return (
    artefact && {
      title: artefact.title,
      label: KINDS[artefact.kind].label,
      icon: KINDS[artefact.kind].icon,
      href: `${router.to(addressOf.artefact(target))}${artboard ? `#${artboard}` : ''}`,
      kind: artefact.kind,
      image: artboard
        ? viewOf(target, artefact.latestVersion, `artboards/${encodeURIComponent(artboard)}/image`)
        : thumbnailOf(artefact),
    }
  )
}

export function referenceIn(address: string): Reference | undefined {
  const url = URL.canParse(address, location.origin) ? new URL(address, location.origin) : undefined
  const [, section, id = ''] = url?.origin === location.origin ? url.pathname.split('/') : []
  const scheme = { pages: 'page', artefacts: 'artefact' }[section ?? '']

  return parseReference(address) ?? (scheme ? parseReference(`${scheme}:${id}${url?.hash ?? ''}`) : undefined)
}
