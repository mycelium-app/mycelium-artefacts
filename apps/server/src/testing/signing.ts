import { randomUUID } from 'node:crypto'

import { calculateJwkThumbprint, importJWK, SignJWT } from 'jose'

import { hashArguments } from '../connections/signed-call.js'
import { MCP_PATH } from '../constants.js'
import { ORIGIN } from './test-app.js'

export const PUBLIC_KEY = {
  kty: 'OKP',
  crv: 'Ed25519',
  x: '11qYAYKxCrfVS_7TyWQHOg7hcvPapiMlrwIaaPcHURo',
} as const
const PRIVATE_KEY = { ...PUBLIC_KEY, d: 'nWGxne_9WmC6hEr0kuwsxERJxWl7MmkZcDusAxyuf2A' }

export const NETWORK = 'harbour'

export type CallToSign = {
  tool: string
  args: unknown
  now: Date
  group?: string | null
  chat?: string
  agent?: string
  id?: string
  seconds?: number
  audience?: string
  network?: string
  keyId?: string
}

export async function signCall(call: CallToSign): Promise<string> {
  const issuedAt = Math.floor(call.now.getTime() / 1000)

  return new SignJWT({
    group: call.group === undefined ? 'g-work' : call.group,
    chat: call.chat ?? 'chat-1',
    agent: call.agent ?? 'Release captain',
    tool: call.tool,
    args: hashArguments(call.args),
  })
    .setProtectedHeader({ alg: 'EdDSA', kid: call.keyId ?? (await calculateJwkThumbprint(PUBLIC_KEY)) })
    .setIssuer(call.network ?? NETWORK)
    .setAudience(call.audience ?? `${ORIGIN}${MCP_PATH}`)
    .setIssuedAt(issuedAt)
    .setExpirationTime(issuedAt + (call.seconds ?? 60))
    .setJti(call.id ?? randomUUID())
    .sign(await importJWK(PRIVATE_KEY, 'EdDSA'))
}
