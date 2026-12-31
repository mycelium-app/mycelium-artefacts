import type { IncomingMessage } from 'node:http'

import { forbidden } from '../common/problem.js'

export function cookieOf(request: IncomingMessage, name: string): string | undefined {
  const pair = request.headers.cookie
    ?.split(';')
    .map((part) => part.trim())
    .find((part) => part.startsWith(`${name}=`))

  return pair && decodeURIComponent(pair.slice(name.length + 1))
}

export function bearerOf(authorization: string | undefined): string | undefined {
  return /^Bearer (.+)$/i.exec(authorization ?? '')?.[1]
}

export function refuseApps(authorization: string | undefined, detail: string): void {
  if (bearerOf(authorization)) {
    throw forbidden('sign_in_with_browser', detail)
  }
}
