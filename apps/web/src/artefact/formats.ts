import { type Design, merge } from '@artefacts/server/artefacts/design-merge'

import type { ArtefactKind } from '../lib/wire'

export type Format = {
  query: string
  parse: (text: string) => unknown
  serialise: (value: unknown) => string
  merge?: (base: unknown, ours: unknown, theirs: unknown) => unknown
}

const text: Format = { query: '', parse: (value) => value, serialise: String }
const json: Format = {
  query: '',
  parse: (value) => JSON.parse(value) as unknown,
  serialise: (value) => JSON.stringify(value),
}
const design: Format = {
  ...json,
  query: '?references=true&html=false',
  merge: (base, ours, theirs) => merge(base as Design, ours as Design, theirs as Design),
}
const nothing: Format = { query: '', parse: () => undefined, serialise: () => '' }

export const FORMATS: Record<ArtefactKind, Format> = {
  design,
  page: text,
  markdown: text,
  drawing: json,
  typst: text,
  doc: json,
  slides: json,
  dashboard: json,
  motion: json,
  design_system: json,
  file: nothing,
}
