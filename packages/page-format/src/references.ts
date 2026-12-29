import type { EmbedKind } from './schema.js'

export type Reference = { kind: EmbedKind; target: string; artboard: string | null }

const REFERENCE =
  /^(page|artefact|artifact):([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})(?:#([\w-]+))?$/i

export function parseReference(address: string): Reference | undefined {
  const [, scheme, target, artboard] = REFERENCE.exec(address) ?? []

  if (!scheme || !target) {
    return undefined
  }

  return {
    kind: scheme.toLowerCase() === 'page' ? 'page' : 'artefact',
    target: target.toLowerCase(),
    artboard: artboard ?? null,
  }
}

export function referenceAddress({ kind, target, artboard }: Reference): string {
  return `${kind}:${target}${artboard ? `#${artboard}` : ''}`
}
