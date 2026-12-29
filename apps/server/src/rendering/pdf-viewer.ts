import { readFileSync } from 'node:fs'
import { readFile } from 'node:fs/promises'
import { join } from 'node:path'

import express, { Router } from 'express'

const asset = (name: string) =>
  readFileSync(new URL(`../../assets/pdf-viewer.${name}`, import.meta.url), 'utf8')
const SCRIPT = asset('js')
const STYLE = asset('css')
const INCLUDES =
  '<link rel="stylesheet" href="/pdfjs/artefact-viewer.css"><script src="/pdfjs/artefact-viewer.js"></script>'
const POLICY =
  "default-src 'none'; script-src 'self' 'wasm-unsafe-eval'; worker-src 'self' blob:; style-src 'self' 'unsafe-inline'; img-src 'self' blob: data:; media-src blob:; font-src 'self' data:; connect-src 'self' blob: data:; base-uri 'none'; form-action 'none'; frame-ancestors 'self'"

export function pdfViewer(directory: string): Router {
  const router = Router()

  router.use((_request, response, next) => {
    response.set({
      'Content-Security-Policy': POLICY,
      'X-Content-Type-Options': 'nosniff',
      'Cache-Control': 'no-cache',
    })
    next()
  })
  router.get('/artefact-viewer.js', (_request, response) => {
    response.type('text/javascript').send(SCRIPT)
  })
  router.get('/artefact-viewer.css', (_request, response) => {
    response.type('text/css').send(STYLE)
  })
  router.get('/web/viewer.html', async (_request, response, next) => {
    const html = await readFile(join(directory, 'web/viewer.html'), 'utf8').catch(() => undefined)

    if (html) {
      response.type('text/html').send(html.replace('<script', () => `${INCLUDES}<script`))
    } else {
      next()
    }
  })
  router.use(express.static(directory, { cacheControl: false }))
  router.use((_request, response) => {
    response.sendStatus(404)
  })

  return router
}
