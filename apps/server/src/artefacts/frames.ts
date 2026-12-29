import { readFileSync } from 'node:fs'

import type { Response } from 'express'

const RUNTIME = readFileSync(new URL('../../assets/page-runtime.js', import.meta.url), 'utf8')

const PAGE_POLICY =
  "sandbox allow-scripts allow-forms allow-popups; default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; img-src data: blob: https://*.basemaps.cartocdn.com https://server.arcgisonline.com; font-src https: data:; connect-src 'none'; form-action 'self'; base-uri 'none'; frame-ancestors 'self'"
const ARTBOARD_POLICY =
  "sandbox allow-scripts; default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; img-src https: data: blob:; font-src https: data:; connect-src 'none'; form-action 'none'; base-uri 'none'; frame-ancestors 'self'"

function sendFrame(response: Response, html: string, policy: string): void {
  response
    .set({
      'Content-Type': 'text/html; charset=utf-8',
      'Cache-Control': 'private, no-cache',
      'X-Content-Type-Options': 'nosniff',
      'Referrer-Policy': 'no-referrer',
      'Content-Security-Policy': policy,
    })
    .send(html)
}

export function sendPage(response: Response, html: string): void {
  const runtime = `<script>${RUNTIME}</script>`
  const included = html.includes('<script')
    ? html.replace('<script', () => `${runtime}<script`)
    : `${html}${runtime}`

  sendFrame(response, included, PAGE_POLICY)
}

export function sendArtboard(response: Response, html: string): void {
  sendFrame(response, html, ARTBOARD_POLICY)
}
