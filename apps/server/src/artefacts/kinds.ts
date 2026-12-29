import { z } from 'zod'

import { badRequest } from '../common/problem.js'
import { withoutNul } from '../common/text.js'
import { MOST_SEARCH_CHARACTERS } from '../constants.js'
import type { ArtefactKind } from '../db/schema.js'

type ContentKind = {
  mediaType: string
  empty?: (title: string) => string
  check?: { schema: z.ZodType; message: string }
}

const token = z.string().regex(/^[A-Za-z0-9_-]+$/)
const valueToken = z.looseObject({ token, value: z.string().min(1) })

const designSystem = z.looseObject({
  colors: z.array(valueToken).nullish(),
  spacing: z.array(valueToken).nullish(),
  radius: z.array(valueToken).nullish(),
  type: z.array(z.looseObject({ token, size: z.string().min(1) })).nullish(),
  components: z.array(z.looseObject({ name: z.string().optional(), html: z.string().optional() })).nullish(),
})

const doc = z.looseObject({
  blocks: z.array(
    z.looseObject({
      type: z.enum(['paragraph', 'heading1', 'heading2', 'heading3', 'bullet', 'numbered']),
      spans: z.array(z.unknown()),
    }),
  ),
})

const slides = z.looseObject({
  slides: z.array(z.looseObject({ id: z.string(), title: z.string(), body: z.array(z.unknown()) })).min(1),
})

const dashboard = z
  .looseObject({
    title: z.unknown().default('Dashboard'),
    schemaVersion: z.unknown().default(39),
    time: z.unknown().default({ from: 'now-6h', to: 'now' }),
    panels: z.array(z.looseObject({ type: z.string() })),
  })
  .transform(({ __inputs, __requires, __elements, ...kept }) => {
    let nextId = Math.max(
      0,
      ...kept.panels.map((panel) => (Number.isInteger(panel['id']) ? Number(panel['id']) : 0)),
    )
    const panels = kept.panels.map((panel, index) => ({
      title: '',
      gridPos: { x: (index * 8) % 24, y: Math.floor((index * 8) / 24) * 4, w: 8, h: 4 },
      ...panel,
      id: Number.isInteger(panel['id']) ? panel['id'] : (nextId += 1),
    }))

    return { ...kept, panels }
  })

const KINDS: Record<ArtefactKind, ContentKind> = {
  design: {
    mediaType: 'application/vnd.mycelium.design+json',
    empty: () => JSON.stringify({ pages: [{ id: 'p1', name: 'Page 1', items: [] }] }),
  },
  page: { mediaType: 'text/html' },
  markdown: { mediaType: 'text/markdown' },
  drawing: {
    mediaType: 'application/vnd.excalidraw+json',
    empty: () =>
      JSON.stringify({
        type: 'excalidraw',
        version: 2,
        source: 'mycelium',
        elements: [],
        appState: {},
        files: {},
      }),
    check: {
      schema: z.looseObject({ elements: z.array(z.unknown()) }),
      message: 'The drawing must be Excalidraw JSON with an elements list.',
    },
  },
  typst: { mediaType: 'text/vnd.typst', empty: (title) => `= ${title}\n` },
  doc: {
    mediaType: 'application/vnd.mycelium.doc+json',
    empty: () => JSON.stringify({ blocks: [{ type: 'paragraph', spans: [] }] }),
    check: {
      schema: doc,
      message:
        'The document must be JSON with a blocks list, and each block needs a type (paragraph, heading1, heading2, heading3, bullet or numbered) and a spans list.',
    },
  },
  slides: {
    mediaType: 'application/vnd.mycelium.slides+json',
    empty: (title) => JSON.stringify({ slides: [{ id: 's1', title, body: [], notes: '' }] }),
    check: {
      schema: slides,
      message:
        'The slides must be JSON with a slides list, and each slide needs an id, a title and a body list.',
    },
  },
  dashboard: {
    mediaType: 'application/vnd.grafana.dashboard+json',
    empty: (title) => JSON.stringify({ title, panels: [] }),
    check: {
      schema: dashboard,
      message:
        'The dashboard must be Grafana dashboard JSON with a panels list, and each panel needs a type.',
    },
  },
  motion: {
    mediaType: 'application/vnd.mycelium.motion+json',
    empty: () =>
      JSON.stringify({ duration: 4000, width: 1280, height: 720, background: '#101418', layers: [] }),
    check: {
      schema: z.looseObject({
        duration: z.number().positive(),
        layers: z.array(
          z.looseObject({ id: z.string(), name: z.string(), shape: z.enum(['rect', 'ellipse', 'text']) }),
        ),
      }),
      message:
        'The scene must be JSON with a duration in milliseconds and a layers list, and each layer needs an id, a name and a shape (rect, ellipse or text).',
    },
  },
  design_system: {
    mediaType: 'application/vnd.mycelium.design-system+json',
    empty: () => JSON.stringify({ colors: [], spacing: [], radius: [], type: [], components: [] }),
    check: {
      schema: designSystem,
      message:
        'The design system must be JSON with colors, spacing, radius, type and components lists, and each token needs a token name and a value.',
    },
  },
  file: { mediaType: 'application/octet-stream' },
}

export type DesignSystem = z.infer<typeof designSystem>

export function mediaTypeOf(kind: ArtefactKind, requested: string | undefined): string {
  return kind === 'file' && requested ? requested : KINDS[kind].mediaType
}

export function emptyContent(kind: ArtefactKind, title: string): Buffer {
  const empty = KINDS[kind].empty

  return Buffer.from(empty ? empty(title) : '')
}

function textOf(content: Buffer, message: string): string {
  try {
    return new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(content)
  } catch {
    throw badRequest('content_invalid', message)
  }
}

export function parseJson(content: Buffer, message: string): unknown {
  try {
    return JSON.parse(textOf(content, message))
  } catch {
    throw badRequest('content_invalid', message)
  }
}

export function normalised(kind: ArtefactKind, content: Buffer): Buffer {
  if (kind === 'file' || kind === 'design') {
    return content
  }

  const check = KINDS[kind].check

  if (!check) {
    textOf(content, 'This must be text in UTF-8.')

    return content
  }

  const parsed = check.schema.safeParse(parseJson(content, check.message))

  if (!parsed.success) {
    throw badRequest('content_invalid', check.message)
  }

  return kind === 'dashboard' ? Buffer.from(JSON.stringify(parsed.data)) : content
}

function htmlText(html: string): string {
  return html
    .replace(/<(script|style)\b[\s\S]*?(<\/\1[^>]*>|$)/gi, ' ')
    .replace(/<[^>]*(>|$)/g, ' ')
    .replaceAll('&nbsp;', ' ')
    .replaceAll('&lt;', '<')
    .replaceAll('&gt;', '>')
    .replaceAll('&quot;', '"')
    .replaceAll('&#39;', "'")
    .replaceAll('&amp;', '&')
}

function strings(value: unknown, fields: string[]): string[] {
  if (typeof value === 'string') {
    return [value]
  }

  if (typeof value !== 'object' || value === null) {
    return []
  }

  return Array.isArray(value)
    ? value.flatMap((item) => strings(item, fields))
    : Object.entries(value).flatMap(([name, field]) => (fields.includes(name) ? strings(field, fields) : []))
}

const TEXT_FIELDS: Partial<Record<ArtefactKind, string[]>> = {
  design: ['pages', 'items', 'name', 'text'],
  drawing: ['elements', 'text'],
  doc: ['blocks', 'spans', 'text'],
  slides: ['slides', 'title', 'body', 'notes'],
  dashboard: ['title', 'panels'],
  motion: ['layers', 'name', 'text'],
  design_system: ['colors', 'components', 'name', 'token'],
}

export function searchableText(kind: ArtefactKind, content: Buffer): string {
  if (kind === 'file') {
    return ''
  }

  const raw = content.toString('utf8')
  const fields = TEXT_FIELDS[kind]
  const text = fields ? strings(JSON.parse(raw), fields).join('\n') : kind === 'page' ? htmlText(raw) : raw

  return withoutNul(text).slice(0, MOST_SEARCH_CHARACTERS)
}

export function tokensOf(system: DesignSystem): { token: string; value: string }[] {
  const { colors, spacing, radius, type } = system

  return [
    ...[colors, spacing, radius].flatMap((entries) => entries ?? []),
    ...(type ?? []).map((entry) => ({ token: entry.token, value: entry.size })),
  ].map((entry) => ({ token: entry.token, value: entry.value }))
}

export function parseDesignSystem(content: Buffer): DesignSystem {
  return designSystem.parse(JSON.parse(content.toString('utf8')))
}

export function withDesignSystem(html: string, system: DesignSystem): string {
  const declarations = tokensOf(system)
    .map(({ token, value }) => `--${token}:${value.replace(/[;{}<]/g, '')};`)
    .join('')
  const style = `<style data-design-system>:root{${declarations}}</style>`
  const plain = html.replace(/<style data-design-system>[\s\S]*?<\/style>/, '')
  const head = plain.search(/<\/head>/i)

  return head < 0 ? `${style}${plain}` : `${plain.slice(0, head)}${style}${plain.slice(head)}`
}
