import { z } from 'zod'

export const CONFIG = Symbol('CONFIG')

const address = z.url().transform((value) => value.replace(/\/+$/, ''))
const optionalText = z
  .string()
  .optional()
  .transform((value) => value?.trim() || undefined)

const environment = z.object({
  DATABASE_URL: z.string().min(1),
  DATA_DIR: z.string().min(1).default('./data'),
  ORIGIN: address,
  PAGES_DOMAIN: z
    .string()
    .regex(/^[a-z0-9.-]+(:\d+)?$/i)
    .transform((value) => value.toLowerCase()),
  SESSION_SECRET: z.string().min(32),
  OIDC_ISSUER: address,
  OIDC_CLIENT_ID: z.string().min(1),
  OIDC_CLIENT_SECRET: optionalText,
  PORT: z.coerce.number().int().min(1).max(65535).default(3000),
  WEB_DIR: z.string().default('../web/dist'),
  PDFJS_DIR: z.string().default('./pdfjs'),
  TYPST_BINARY: z.string().default('typst'),
  BROWSER_URL: optionalText,
  PROMETHEUS_URL: optionalText,
  MYCELIUM_URL: address.optional(),
  SKIP_MIGRATIONS: z.stringbool().default(false),
})

export type Config = {
  databaseUrl: string
  dataDir: string
  origin: string
  pagesDomain: string
  sessionSecret: string
  oidc: { issuer: string; clientId: string; clientSecret: string | undefined }
  port: number
  webDir: string
  pdfjsDir: string
  typstBinary: string
  browserUrl: string | undefined
  prometheusUrl: string | undefined
  myceliumUrl: string | undefined
  skipMigrations: boolean
}

export class ConfigError extends Error {}

export function loadConfig(env: Record<string, string | undefined>): Config {
  const parsed = environment.safeParse(env)

  if (!parsed.success) {
    const names = [...new Set(parsed.error.issues.map((issue) => issue.path.join('.')))]

    throw new ConfigError(`Set or correct these environment variables: ${names.join(', ')}.`)
  }

  const value = parsed.data
  const host = new URL(value.ORIGIN).host

  if (host === value.PAGES_DOMAIN || host.endsWith(`.${value.PAGES_DOMAIN}`)) {
    throw new ConfigError(
      'PAGES_DOMAIN must not contain the host of ORIGIN: public pages run untrusted scripts.',
    )
  }

  return {
    databaseUrl: value.DATABASE_URL,
    dataDir: value.DATA_DIR,
    origin: value.ORIGIN,
    pagesDomain: value.PAGES_DOMAIN,
    sessionSecret: value.SESSION_SECRET,
    oidc: {
      issuer: value.OIDC_ISSUER,
      clientId: value.OIDC_CLIENT_ID,
      clientSecret: value.OIDC_CLIENT_SECRET,
    },
    port: value.PORT,
    webDir: value.WEB_DIR,
    pdfjsDir: value.PDFJS_DIR,
    typstBinary: value.TYPST_BINARY,
    browserUrl: value.BROWSER_URL,
    prometheusUrl: value.PROMETHEUS_URL,
    myceliumUrl: value.MYCELIUM_URL,
    skipMigrations: value.SKIP_MIGRATIONS,
  }
}
