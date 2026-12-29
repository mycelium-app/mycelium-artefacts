import type { Artefact } from './wire'

export function viewOf(id: string, version: number, view: string): string {
  return `/api/artefacts/${id}/versions/${version}/${view}`
}

export function thumbnailOf({ id, latestVersion, hasThumbnail }: Artefact): string | undefined {
  return hasThumbnail ? viewOf(id, latestVersion, 'thumbnail') : undefined
}
