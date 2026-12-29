import { referenceAddress } from '@artefacts/page-format/references'

import type { References } from '../editor/references'
import { KINDS } from '../lib/kinds'
import type { PageContent } from './site.svelte'

export function viewsOf(id: string, version: number): string {
  return `/_site/artefacts/${id}/versions/${version}`
}

export function siteReferences(found: PageContent['references']): References {
  return ({ kind, target, artboard }) => {
    const shown = found[referenceAddress({ kind, target, artboard: null })]

    if (!shown) {
      return undefined
    }

    const { title, artefact, url } = shown
    const views = artefact && viewsOf(target, artefact.latestVersion)
    const address = url ?? (artefact ? `/artefacts/${target}` : undefined)

    return {
      title,
      label: artefact ? KINDS[artefact.kind].label : 'Page',
      icon: kind === 'page' ? 'page' : artefact ? KINDS[artefact.kind].icon : 'file',
      href: address && `${address}${artboard ? `#${artboard}` : ''}`,
      kind: artefact?.kind ?? 'page',
      image:
        views && artboard
          ? `${views}/artboards/${encodeURIComponent(artboard)}/image`
          : views && artefact?.hasThumbnail
            ? `${views}/thumbnail`
            : undefined,
    }
  }
}
