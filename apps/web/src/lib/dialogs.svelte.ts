import type { VersionRule } from './wire'

type OpenDialog =
  | { kind: 'group'; id?: string }
  | { kind: 'remove-group' | 'match-groups' | 'disconnect'; id: string }
  | { kind: 'connect' }
  | { kind: 'collection'; id?: string }
  | { kind: 'place-page'; id?: string }
  | { kind: 'place-artefact'; id: string }
  | { kind: 'delete'; target: 'artefact' | 'page' | 'collection'; id: string }
  | { kind: 'keep-versions'; place: 'settings'; rule: VersionRule }
  | {
      kind: 'keep-versions'
      place: 'artefact' | 'page'
      id: string
      rule: VersionRule | null
    }

class Dialogs {
  current = $state.raw<OpenDialog>()

  open(dialog: OpenDialog): void {
    this.current = dialog
  }

  close = (): void => {
    this.current = undefined
  }
}

export const dialogs = new Dialogs()
