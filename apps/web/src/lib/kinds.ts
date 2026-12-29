import type { IconName } from './ui/icons'
import type { ArtefactKind } from './wire'

type Kind = { label: string; icon: IconName; art: 'boards' | 'bars' | 'slide' | 'text' }

export const KINDS: Record<ArtefactKind, Kind> = {
  design: { label: 'Design', icon: 'design', art: 'boards' },
  page: { label: 'Web page', icon: 'globe', art: 'boards' },
  markdown: { label: 'Markdown', icon: 'file', art: 'text' },
  drawing: { label: 'Drawing', icon: 'edit', art: 'boards' },
  typst: { label: 'Typst', icon: 'code', art: 'text' },
  doc: { label: 'Document', icon: 'bullets', art: 'text' },
  slides: { label: 'Slides', icon: 'screen', art: 'slide' },
  dashboard: { label: 'Dashboard', icon: 'chart', art: 'bars' },
  motion: { label: 'Motion', icon: 'arrow', art: 'slide' },
  design_system: { label: 'Design system', icon: 'sun', art: 'boards' },
  file: { label: 'File', icon: 'file', art: 'text' },
}

export const KIND_NAMES = Object.keys(KINDS) as ArtefactKind[]
