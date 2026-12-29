type OpenDialog =
  | { kind: 'group'; id?: string }
  | { kind: 'remove-group' | 'match-groups' | 'disconnect'; id: string }
  | { kind: 'connect' }
  | { kind: 'collection'; id?: string }
  | { kind: 'place-page'; id?: string }
  | { kind: 'place-artefact'; id: string }
  | { kind: 'delete'; target: 'artefact' | 'page' | 'collection'; id: string }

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
