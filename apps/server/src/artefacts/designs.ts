import { createHash } from 'node:crypto'

import { z } from 'zod'

import { badRequest, Problem } from '../common/problem.js'
import { ARTBOARD_GAP, ARTBOARD_HEIGHT, ARTBOARD_WIDTH, MOST_FILE_BYTES } from '../constants.js'
import { type Design, type Item, itemsOf, nextId } from './design-merge.js'
import { parseJson } from './kinds.js'

const item = z.looseObject({ id: z.string(), type: z.string() })
const page = z.looseObject({ id: z.string(), items: z.array(item) })
const design = z.looseObject({ pages: z.array(page) })
const artboard = z.looseObject({ html: z.string().optional(), html_sha256: z.string().optional() })

export type Artboards = Map<string, Buffer>

export type ArtboardChange = {
  artboard?: string | undefined
  page?: string | undefined
  name?: string | undefined
  x?: number | undefined
  y?: number | undefined
  w?: number | undefined
  h?: number | undefined
  html: string
}

const INVALID = 'The design must be JSON with a pages list, and each page needs an id and an items list.'

export const sha256Of = (content: Buffer) => createHash('sha256').update(content).digest('hex')

export function parseDesign(content: Buffer): Design {
  const parsed = design.safeParse(parseJson(content, INVALID))

  if (!parsed.success) {
    throw badRequest('content_invalid', INVALID)
  }

  return parsed.data
}

const isArtboard = (candidate: Item) => candidate.type === 'artboard'
const nameOf = (candidate: Item) => String(candidate['name'] ?? candidate.id)

function mapItems(from: Design, change: (candidate: Item) => Item): Design {
  return { ...from, pages: from.pages.map((each) => ({ ...each, items: each.items.map(change) })) }
}

export function split(whole: Design): { design: Design; added: Artboards; kept: Map<string, string> } {
  const added: Artboards = new Map()
  const kept = new Map<string, string>()

  const stored = mapItems(whole, (candidate) => {
    if (!isArtboard(candidate)) {
      return candidate
    }

    const { html, html_sha256: reference, ...fields } = artboard.parse(candidate)

    if (html === undefined) {
      if (reference === undefined) {
        throw badRequest(
          'artboard_html_missing',
          `The artboard "${nameOf(candidate)}" has no HTML. Send its html.`,
        )
      }

      kept.set(reference, nameOf(candidate))

      return candidate
    }

    const content = Buffer.from(html)

    if (content.length > MOST_FILE_BYTES) {
      throw new Problem(
        413,
        'artboard_too_large',
        `The artboard "${nameOf(candidate)}" is larger than 20 MB. Use a smaller file.`,
      )
    }

    const sha256 = sha256Of(content)
    added.set(sha256, content)

    return { ...fields, id: candidate.id, type: candidate.type, html_sha256: sha256 }
  })

  return { design: stored, added, kept }
}

export function artboardHashes(stored: Design): string[] {
  const hashes = itemsOf(stored)
    .filter(isArtboard)
    .map((each) => String(each['html_sha256']))

  return [...new Set(hashes)]
}

export type ArtboardParts = { references: boolean; html: boolean }

export const WITH_HTML: ArtboardParts = { references: false, html: true }

export function findArtboard(artboards: Item[], wanted: string): Item | undefined {
  return (
    artboards.find((each) => each.id === wanted) ??
    artboards.find((each) => nameOf(each).toLowerCase() === wanted.toLowerCase())
  )
}

export async function join(
  stored: Design,
  read: (sha256: string) => Promise<Buffer>,
  show: ArtboardParts,
): Promise<Design> {
  if (!show.html) {
    return stored
  }

  const hashes = artboardHashes(stored)
  const contents = await Promise.all(hashes.map((sha256) => read(sha256)))
  const htmlOf = new Map(hashes.map((sha256, index) => [sha256, contents[index]?.toString('utf8')]))

  return mapItems(stored, (candidate) => {
    if (!isArtboard(candidate)) {
      return candidate
    }

    const { html_sha256: reference, ...fields } = candidate
    const html = htmlOf.get(String(reference))

    return { ...fields, ...(show.references ? { html_sha256: reference } : {}), html } as Item
  })
}

export function setArtboard(from: Design, change: ArtboardChange): { design: Design; id: string } {
  const { artboard: wanted, page: pageId, html, ...given } = change
  const fields = Object.fromEntries(Object.entries(given).filter(([, value]) => value !== undefined))

  if (wanted !== undefined) {
    if (!itemsOf(from).some((each) => isArtboard(each) && each.id === wanted)) {
      throw badRequest('artboard_not_found', `The design has no artboard ${wanted}.`)
    }

    const changed = mapItems(from, (each) => {
      const { html_sha256: _, ...kept } = each

      return each.id === wanted ? ({ ...kept, ...fields, html } as Item) : each
    })

    return { design: changed, id: wanted }
  }

  const pages = from.pages.length > 0 ? from.pages : [{ id: 'p1', name: 'Page 1', items: [] }]
  const target = pageId === undefined ? pages[0] : pages.find((each) => each.id === pageId)

  if (!target) {
    throw badRequest('page_not_found', `The design has no page ${pageId}.`)
  }

  const beside = target.items.filter(isArtboard)
  const edges = beside.map((each) => Number(each['x'] ?? 0) + Number(each['w'] ?? 0) + ARTBOARD_GAP)
  const added = {
    id: nextId(from, 'a'),
    type: 'artboard',
    name: `Artboard ${beside.length + 1}`,
    x: edges.length > 0 ? Math.round(Math.max(...edges)) : 0,
    y: 0,
    w: ARTBOARD_WIDTH,
    h: ARTBOARD_HEIGHT,
    ...fields,
    html,
  }

  return {
    design: {
      ...from,
      pages: pages.map((each) => (each === target ? { ...each, items: [...each.items, added] } : each)),
    },
    id: added.id,
  }
}

export function removeItem(from: Design, id: string): Design {
  if (!itemsOf(from).some((each) => each.id === id)) {
    throw badRequest('item_not_found', `The design has no item ${id}.`)
  }

  return {
    ...from,
    pages: from.pages.map((each) => ({
      ...each,
      items: each.items.filter((candidate) => candidate.id !== id),
    })),
  }
}
