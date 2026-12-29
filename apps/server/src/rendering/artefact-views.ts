import { Inject, Injectable } from '@nestjs/common'
import type { Response } from 'express'

import type { Artefact, ContentVersion } from '../artefacts/artefacts.schemas.js'
import { contentQuery } from '../artefacts/artefacts.schemas.js'
import { ArtefactsService } from '../artefacts/artefacts.service.js'
import { sendContent } from '../artefacts/content.js'
import { sendArtboard, sendPage } from '../artefacts/frames.js'
import type { Actor } from '../auth/actor.js'
import { badRequest, notFound } from '../common/problem.js'
import { DashboardsService, panelQuery } from './dashboards.service.js'
import { SnapshotsService } from './snapshots.service.js'
import { TypstService } from './typst.service.js'

export type View<Version = number> = {
  actor: Actor
  id: string
  version: Version
  path: string[]
  query: unknown
}

const PDF = 'application/pdf'
const SHOWN_IN_PLACE = /^(application\/pdf|image\/(?!svg)[\w.+-]+)$/

function fileName(title: string, extension = ''): string {
  const name = `${title}${title.toLowerCase().endsWith(extension) ? '' : extension}`

  return `filename*=UTF-8''${encodeURIComponent(name).replaceAll("'", '%27')}`
}

export function sendFile(response: Response, { title }: Artefact, mediaType: string, body: Buffer): void {
  const isShown = SHOWN_IN_PLACE.test(mediaType)

  response
    .set({
      'Content-Type': mediaType,
      'Content-Disposition': `${isShown ? 'inline' : 'attachment'}; ${fileName(title)}`,
      'Cache-Control': 'private, no-cache',
      'X-Content-Type-Options': 'nosniff',
      ...(mediaType === PDF ? {} : { 'Content-Security-Policy': 'sandbox' }),
    })
    .send(body)
}

@Injectable()
export class ArtefactViews {
  constructor(
    @Inject(ArtefactsService) private readonly artefacts: ArtefactsService,
    @Inject(TypstService) private readonly typst: TypstService,
    @Inject(SnapshotsService) private readonly snapshots: SnapshotsService,
    @Inject(DashboardsService) private readonly dashboards: DashboardsService,
  ) {}

  async send(response: Response, view: View): Promise<void> {
    const { actor, id, version, query } = view
    const [name, item = '', part] = view.path

    if (name === 'artboards' && part === 'image') {
      sendPicture(response, await this.snapshots.artboardImage(actor, id, version, item))
    } else if (name === 'thumbnail') {
      sendPicture(response, await this.artefacts.thumbnail(actor, id, version))
    } else if (name === 'typst') {
      response.json(await this.typst.document(actor, id, version))
    } else if (name === 'typst.pdf') {
      const { title } = await this.artefacts.get(actor, id)
      response
        .set({ 'Content-Type': PDF, 'Content-Disposition': `attachment; ${fileName(title, '.pdf')}` })
        .send(await this.typst.pdf(actor, id, version))
    } else if (name === 'panels') {
      const range = panelQuery.safeParse(query)

      if (!range.success) {
        throw badRequest('range_invalid', 'Choose a time range of 1h, 24h, 7d or 30d.')
      }

      response.json(await this.dashboards.panel(actor, id, version, Number(item), range.data))
    } else {
      await this.sendStored(response, view)
    }
  }

  async sendProposed(response: Response, view: View<{ proposed: string }>): Promise<void> {
    if (view.path[0] === 'typst') {
      const { body } = await this.artefacts.content(view.actor, view.id, view.version)
      response.json({ ...(await this.typst.preview(body.toString('utf8'))), shownVersion: null })
    } else {
      await this.sendStored(response, view)
    }
  }

  private async sendStored(
    response: Response,
    { actor, id, version, path: [name, item, part], query }: View<ContentVersion>,
  ): Promise<void> {
    if (name === 'content') {
      const shown = contentQuery.safeParse(query)

      if (!shown.success) {
        throw badRequest('invalid_request', 'Correct these fields: references, html.')
      }

      sendContent(response, await this.artefacts.content(actor, id, version, shown.data))
    } else if (name === 'file') {
      const { mediaType, body } = await this.artefacts.content(actor, id, version)
      sendFile(response, await this.artefacts.get(actor, id), mediaType, body)
    } else if (name === 'page') {
      const { kind } = await this.artefacts.get(actor, id)

      if (kind !== 'page') {
        throw notFound('That web page')
      }

      const { body } = await this.artefacts.content(actor, id, version)
      sendPage(response, body.toString('utf8'))
    } else if (name === 'artboards' && item && !part) {
      const { html } = await this.artefacts.artboard(actor, id, version, item)
      sendArtboard(response, html)
    } else {
      throw notFound('That address')
    }
  }
}

function sendPicture(response: Response, png: Buffer): void {
  response
    .set({
      'Content-Type': 'image/png',
      'Cache-Control': 'private, max-age=31536000, immutable',
      'X-Content-Type-Options': 'nosniff',
    })
    .send(png)
}
