import type { z } from 'zod'

import type { Agent } from '../auth/actor.js'

export type Tool = {
  name: string
  description: string
  input: z.ZodObject
  readOnly: boolean
  run: (agent: Agent, args: unknown) => Promise<string[]>
}

export function tool<Input extends z.ZodObject>(definition: {
  name: string
  description: string
  input: Input
  readOnly?: boolean
  run: (agent: Agent, args: z.infer<Input>) => Promise<string[]>
}): Tool {
  return {
    ...definition,
    readOnly: definition.readOnly ?? false,
    run: (agent, args) => definition.run(agent, definition.input.parse(args)),
  }
}

const escaped = (text: string) =>
  text.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('"', '&quot;')

export function dataBlock(name: string, attributes: Record<string, string | null>, text: string): string {
  const written = Object.entries(attributes)
    .filter((entry): entry is [string, string] => entry[1] !== null)
    .map(([key, value]) => ` ${key}="${escaped(value)}"`)

  return `<${name}${written.join('')}>\n${text.replaceAll('<', '&lt;')}\n</${name}>`
}
