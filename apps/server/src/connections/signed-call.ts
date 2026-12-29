import { createHash } from 'node:crypto'

import { calculateJwkThumbprint, importJWK, type JWK, jwtVerify } from 'jose'
import { z } from 'zod'

import { CLOCK_TOLERANCE_SECONDS, LONGEST_CALL_SECONDS } from '../constants.js'

const claims = z.object({
  iat: z.number(),
  exp: z.number(),
  jti: z.string().min(16).max(200),
  group: z.string().min(1).max(200).nullable(),
  chat: z.string().min(1).max(200),
  agent: z.string().trim().min(1).max(200),
  tool: z.string().min(1),
  args: z.string().min(1),
})

export type SignedCall = {
  id: string
  keyId: string
  expiresAt: Date
  group: string | null
  chat: string
  agent: string
}

export type ExpectedCall = {
  network: string
  audience: string
  tool: string
  args: unknown
  publicKey: JWK
  now: Date
}

export function canonicalJson(value: unknown): string {
  if (Array.isArray(value)) {
    return `[${value.map((item) => canonicalJson(item)).join(',')}]`
  }

  if (typeof value === 'object' && value !== null) {
    const fields = Object.entries(value)
      .filter(([, field]) => field !== undefined)
      .sort(([left], [right]) => (left < right ? -1 : 1))
      .map(([name, field]) => `${JSON.stringify(name)}:${canonicalJson(field)}`)

    return `{${fields.join(',')}}`
  }

  return JSON.stringify(value)
}

export function hashArguments(args: unknown): string {
  return createHash('sha256').update(canonicalJson(args)).digest('base64url')
}

export async function verifyCall(token: string, expected: ExpectedCall): Promise<SignedCall | undefined> {
  const keyId = await calculateJwkThumbprint(expected.publicKey)
  const payload = await importJWK(expected.publicKey, 'EdDSA')
    .then((key) =>
      jwtVerify(token, key, {
        algorithms: ['EdDSA'],
        issuer: expected.network,
        audience: expected.audience,
        clockTolerance: CLOCK_TOLERANCE_SECONDS,
        maxTokenAge: LONGEST_CALL_SECONDS,
        currentDate: expected.now,
      }),
    )
    .then(
      (verified) =>
        verified.protectedHeader.kid === keyId ? claims.safeParse(verified.payload).data : undefined,
      () => undefined,
    )

  if (
    !payload ||
    payload.exp - payload.iat > LONGEST_CALL_SECONDS ||
    payload.tool !== expected.tool ||
    payload.args !== hashArguments(expected.args)
  ) {
    return undefined
  }

  return {
    id: payload.jti,
    keyId,
    expiresAt: new Date((payload.exp + CLOCK_TOLERANCE_SECONDS) * 1000),
    group: payload.group,
    chat: payload.chat,
    agent: payload.agent,
  }
}
