import { existsSync } from 'node:fs'
import { readFile } from 'node:fs/promises'
import { join } from 'node:path'

import { Inject, Injectable, Logger } from '@nestjs/common'
import express, { type NextFunction, type Request, type Response, Router } from 'express'
import { z } from 'zod'

import { dataKey, dataValue, versionNumber } from '../artefacts/artefacts.schemas.js'
import { ArtefactsService } from '../artefacts/artefacts.service.js'
import { cookieOf } from '../auth/credentials.js'
import { badRequest, forbidden, notFound, Problem, signInRequired } from '../common/problem.js'
import { CONFIG, type Config } from '../config/config.js'
import { MOST_JSON_BYTES, SITE_COOKIE, SITE_KEEP_ALIVE_MS } from '../constants.js'
import { ArtefactViews } from '../rendering/artefact-views.js'
import { pdfViewer } from '../rendering/pdf-viewer.js'
import { searchQuery } from '../search/search.schemas.js'
import { escaped, sendNotice } from './notice.js'
import { type Site, type SiteArtefact, SitesService } from './sites.service.js'

const SITE_POLICY =
  "default-src 'none'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob: https:; font-src 'self' data:; connect-src 'self'; frame-src 'self'; worker-src 'self' blob:; base-uri 'none'; form-action 'none'; frame-ancestors 'none'"

const identifier = z.uuid()

function idIn(value: unknown): string {
  const parsed = identifier.safeParse(value)

  if (!parsed.success) {
    throw notFound('That address')
  }

  return parsed.data
}

@Injectable()
export class SiteRoutes {
  readonly router = Router()
  private readonly logger = new Logger('Sites')

  constructor(
    @Inject(CONFIG) private readonly config: Config,
    @Inject(SitesService) private readonly sites: SitesService,
    @Inject(ArtefactsService) private readonly artefacts: ArtefactsService,
    @Inject(ArtefactViews) private readonly views: ArtefactViews,
  ) {
    const { router } = this

    router.use((_request, response, next) => {
      response.set({ 'X-Content-Type-Options': 'nosniff', 'Referrer-Policy': 'no-referrer' })
      next()
    })
    router.get('/_enter', (request, response) => this.enter(request, response))
    router.use('/assets', express.static(join(config.webDir, 'assets'), { immutable: true, maxAge: '1y' }))
    router.use('/pdfjs', pdfViewer(config.pdfjsDir))
    router.get('/_pdfjs/{*path}', (_request, response) => response.redirect('/'))
    router.get('/_site', async (request, response) => {
      response.json(await this.sites.contents(await this.siteOf(request)))
    })
    router.get('/_site/search', async (request, response) => {
      const { data } = searchQuery.pick({ q: true }).safeParse(request.query)

      if (!data) {
        throw badRequest('invalid_request', 'Search for 4,000 characters or fewer.')
      }

      response.json(await this.sites.search(await this.siteOf(request), data.q))
    })
    router.get('/_site/changes', async (request, response) => {
      this.sendChanges(await this.siteOf(request), request, response)
    })
    router.get('/_site/pages/:id', async (request, response) => {
      response.json(await this.sites.page(await this.siteOf(request), idIn(request.params['id'])))
    })
    router.get('/_site/artefacts/:id', async (request, response) => {
      response.json(await this.sites.artefact(await this.siteOf(request), idIn(request.params['id'])))
    })
    router.get('/_site/artefacts/:id/versions/:version/*path', async (request, response) => {
      const site = await this.siteOf(request)
      const { id, latestVersion } = await this.sites.artefact(site, idIn(request.params['id']))
      const { data: version } = versionNumber.safeParse(request.params['version'])
      const path = request.params['path'] as unknown as string[]

      if (version !== latestVersion) {
        throw notFound('That version')
      }

      if (path[0] === 'panels' && !site.isOwner) {
        throw forbidden('figures_private', 'Only the owner of this dashboard sees its live figures.')
      }

      await this.views.send(response, { actor: site.owner, id, version, path, query: request.query })
    })
    router.get('/_site/artefacts/:id/data', async (request, response) => {
      const site = await this.siteOf(request)
      const { id } = await this.sites.artefact(site, idIn(request.params['id']))
      response.json(await this.artefacts.listData(site.owner, id))
    })
    router.put(
      '/_site/artefacts/:id/data/:key',
      express.json({ limit: MOST_JSON_BYTES }),
      async (request, response) => {
        const site = await this.ownSiteOf(request)
        const { id } = await this.sites.artefact(site, idIn(request.params['id']))
        const key = dataKey.safeParse(request.params['key'])
        const body = dataValue.safeParse(request.body)

        if (!key.success || !body.success) {
          throw badRequest('invalid_request', 'Send a value under a key of 1 to 200 characters.')
        }

        response.json(await this.artefacts.putData(site.owner, id, key.data, body.data.value))
      },
    )
    router.use('/_site', () => {
      throw notFound('That address')
    })
    router.get('/{*path}', (request, response) => this.show(request, response))
    router.use(() => {
      throw notFound('That address')
    })
    router.use((error: unknown, _request: Request, response: Response, next: NextFunction) => {
      if (error instanceof Problem && !response.headersSent) {
        response.status(error.getStatus()).json({ code: error.code, message: error.detail })
      } else if (response.headersSent) {
        next(error)
      } else {
        this.logger.error(error instanceof Error ? (error.stack ?? error.message) : String(error))
        response.status(500).json({
          code: 'server_error',
          message: 'The server failed to answer. Try again in a minute.',
        })
      }
    })
  }

  private async show(request: Request, response: Response): Promise<void> {
    const name = this.nameOf(request)
    const opened = await this.sites.open(name, cookieOf(request, SITE_COOKIE))

    if ('refused' in opened) {
      this.refuse(response, name, request.originalUrl, opened.refused)

      return
    }

    const { title, artefact } = await this.sites.contents(opened.site)

    if (artefact?.kind === 'file' && request.path === '/') {
      await this.showFile(response, opened.site, artefact, request.query['raw'] === '1')

      return
    }

    const index = join(this.config.webDir, 'site.html')

    if (!existsSync(index)) {
      sendNotice(response, 503, 'This page is not ready', 'The web files are missing. Set WEB_DIR.')

      return
    }

    const html = await readFile(index, 'utf8')

    response
      .set({
        'Content-Type': 'text/html; charset=utf-8',
        'Cache-Control': 'no-cache',
        'Content-Security-Policy': SITE_POLICY,
      })
      .send(html.replace(/<title>.*?<\/title>/, () => `<title>${escaped(title)}</title>`))
  }

  private async showFile(
    response: Response,
    { owner }: Site,
    artefact: SiteArtefact,
    isRaw: boolean,
  ): Promise<void> {
    const file = `/_site/artefacts/${artefact.id}/versions/${artefact.latestVersion}/file`

    if (
      !isRaw &&
      artefact.mediaType === 'application/pdf' &&
      existsSync(join(this.config.pdfjsDir, 'web/viewer.html'))
    ) {
      response.redirect(`/pdfjs/web/viewer.html?file=${encodeURIComponent(file)}`)

      return
    }

    await this.views.send(response, {
      actor: owner,
      id: artefact.id,
      version: artefact.latestVersion,
      path: ['file'],
      query: {},
    })
  }

  private refuse(
    response: Response,
    name: string,
    path: string,
    reason: 'missing' | 'sign_in' | 'other_person',
  ): void {
    if (reason === 'sign_in') {
      const query = new URLSearchParams({ name, path })
      response.redirect(`${this.config.origin}/api/sites/enter?${query}`)
    } else if (reason === 'missing') {
      sendNotice(
        response,
        404,
        'Nothing is here',
        'Check the link, or ask the person who shared it with you.',
      )
    } else {
      sendNotice(
        response,
        403,
        'You cannot open this',
        'It belongs to someone else. Ask them to make it public.',
      )
    }
  }

  private enter(request: Request, response: Response): void {
    const { ticket, path } = request.query
    const cookie = this.sites.enter(this.nameOf(request), typeof ticket === 'string' ? ticket : '')
    const wanted = URL.parse(typeof path === 'string' ? path : '/', 'http://site.invalid')

    if (!cookie) {
      sendNotice(response, 400, 'The sign-in took too long', 'Open the link again.')

      return
    }

    response.cookie(SITE_COOKIE, cookie, {
      path: '/',
      httpOnly: true,
      sameSite: 'lax',
      secure: this.config.origin.startsWith('https:'),
    })
    response.redirect(
      wanted?.host === 'site.invalid' ? `/${wanted.pathname.replace(/^\/+/, '')}${wanted.search}` : '/',
    )
  }

  private sendChanges(site: Site, request: Request, response: Response): void {
    response.set({ 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-store' })
    response.write(': open\n\n')

    const changes = this.sites.changes(site).subscribe(({ type }) => response.write(`data: ${type}\n\n`))
    const alive = setInterval(() => response.write(': open\n\n'), SITE_KEEP_ALIVE_MS)

    request.on('close', () => {
      changes.unsubscribe()
      clearInterval(alive)
    })
  }

  private nameOf(request: Request): string {
    return this.sites.nameIn((request.headers.host ?? '').toLowerCase()) ?? ''
  }

  private async siteOf(request: Request): Promise<Site> {
    const opened = await this.sites.open(this.nameOf(request), cookieOf(request, SITE_COOKIE))

    if ('site' in opened) {
      return opened.site
    }

    throw opened.refused === 'sign_in' ? signInRequired() : notFound('That address')
  }

  private async ownSiteOf(request: Request): Promise<Site> {
    const site = await this.siteOf(request)

    if (!site.isOwner) {
      throw new Problem(401, 'sign_in_required', 'Sign in to save changes.')
    }

    if (URL.parse(request.headers.origin ?? '')?.host !== request.headers.host) {
      throw forbidden('other_site', 'Save changes from the page itself.')
    }

    return site
  }
}
