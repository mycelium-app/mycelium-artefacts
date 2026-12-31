import { z } from 'zod'

import { networkId, publicKey } from '../connections/connections.schemas.js'

const LOOPBACK = new Set(['localhost', '127.0.0.1', '[::1]'])

function isAllowed(address: string): boolean {
  const url = URL.parse(address)

  return (
    url !== null &&
    !url.hash &&
    !url.username &&
    !url.password &&
    (url.protocol === 'https:' || (url.protocol === 'http:' && LOOPBACK.has(url.hostname)))
  )
}

const redirectUri = z
  .string()
  .max(2000)
  .refine(isAllowed, 'Use an https address, or http on localhost, without a fragment.')
const challenge = z.string().regex(/^[\w-]{43}$/, 'Send an S256 code challenge.')

export const registration = z.object({
  client_name: z.string().trim().min(1).max(100).default('Connected app'),
  redirect_uris: z.array(redirectUri).min(1).max(10),
})

export const authorization = z.object({
  response_type: z.literal('code'),
  client_id: z.string().min(1),
  redirect_uri: redirectUri,
  code_challenge: challenge,
  code_challenge_method: z.literal('S256'),
  state: z.string().max(4000).optional(),
  resource: z.string().optional(),
  device: z.string().trim().max(60).optional(),
  network: networkId.optional(),
  public_key: publicKey.shape.x.optional(),
})
export const authorizationAnswer = z.object({
  request: authorization,
  allow: z.boolean(),
  groupId: z.uuid().nullable().default(null),
})

export const tokenRequest = z.object({
  grant_type: z.string(),
  code: z.string().default(''),
  client_id: z.string().default(''),
  redirect_uri: z.string().default(''),
  code_verifier: z.string().default(''),
})

export const revocationRequest = z.object({ token: z.string().min(1) })

export type Registration = z.infer<typeof registration>
export type Authorization = z.infer<typeof authorization>
export type AuthorizationAnswer = z.infer<typeof authorizationAnswer>
export type TokenRequest = z.infer<typeof tokenRequest>

export type Tokens = { access_token: string; network_token?: string }

export type AuthorizationDetails = {
  appName: string
  returnsTo: string
  actsAs: 'agent' | 'person'
  groupId: string | null
  forAllGroups: boolean
}
