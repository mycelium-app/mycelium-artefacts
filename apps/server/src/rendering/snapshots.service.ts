import { Inject, Injectable, Logger, type OnApplicationBootstrap, type OnModuleDestroy } from '@nestjs/common'
import type { Subscription } from 'rxjs'

import { type Artboard, ArtefactsService } from '../artefacts/artefacts.service.js'
import { ArtefactsRepository } from '../artefacts/artefacts.repository.js'
import { FilesRepository } from '../artefacts/files.repository.js'
import type { Actor } from '../auth/actor.js'
import { unavailable } from '../common/problem.js'
import { Slots } from '../common/slots.js'
import { CONFIG, type Config } from '../config/config.js'
import {
  ARTBOARD_HEIGHT,
  ARTBOARD_WIDTH,
  MOST_SNAPSHOT_HEIGHT,
  MOST_SNAPSHOT_WIDTH,
  MOST_SNAPSHOTS,
  SNAPSHOT_HEIGHT,
  SNAPSHOT_WIDTH,
} from '../constants.js'
import { EventsService } from '../events/events.service.js'
import { screenshot } from './browser.js'

const within = (size: number, largest: number) => Math.min(Math.max(Math.round(size), 1), largest)

@Injectable()
export class SnapshotsService implements OnApplicationBootstrap, OnModuleDestroy {
  private readonly logger = new Logger('Snapshots')
  private readonly slots = new Slots(MOST_SNAPSHOTS)
  private changes: Subscription | undefined

  constructor(
    @Inject(CONFIG) private readonly config: Config,
    @Inject(ArtefactsService) private readonly artefacts: ArtefactsService,
    @Inject(ArtefactsRepository) private readonly repository: ArtefactsRepository,
    @Inject(FilesRepository) private readonly files: FilesRepository,
    @Inject(EventsService) private readonly events: EventsService,
  ) {}

  onApplicationBootstrap(): void {
    if (!this.config.browserUrl) {
      return
    }

    this.changes = this.events.all().subscribe(({ ownerId, change }) => {
      if (change.type === 'artefact' && change.version !== undefined) {
        this.thumbnail(ownerId, change.id, change.version).catch((error: unknown) =>
          this.logger.warn(`The snapshot of ${change.id} failed: ${String(error)}`),
        )
      }
    })
  }

  onModuleDestroy(): void {
    this.changes?.unsubscribe()
  }

  async artboardImage(actor: Actor, id: string, version: number, wanted: string): Promise<Buffer> {
    const artboard = await this.artefacts.artboard(actor, id, version, wanted)
    const kept = await this.repository.findRender(id, version, artboard.id)

    if (kept) {
      return this.files.read(kept)
    }

    const image = await this.drawn(artboard)
    await this.repository.addRender(id, version, artboard.id, await this.files.save(image))

    return image
  }

  private async thumbnail(ownerId: string, id: string, version: number): Promise<void> {
    const actor = { kind: 'person', ownerId, name: '' } as const
    const artefact = await this.artefacts.get(actor, id)

    if (artefact.hasThumbnail || artefact.latestVersion !== version) {
      return
    }

    const html = await this.htmlOf(actor, artefact)

    if (html) {
      const sha256 = await this.files.save(await this.drawn(html))
      await this.repository.setThumbnail(id, version, sha256)
      this.events.announce(ownerId, { type: 'artefact', id })
    }
  }

  private async htmlOf(
    actor: Actor,
    { id, kind, latestVersion }: { id: string; kind: string; latestVersion: number },
  ): Promise<Omit<Artboard, 'id'> | undefined> {
    if (kind === 'design') {
      return this.artefacts.artboard(actor, id, latestVersion, null).catch(() => undefined)
    }

    if (kind !== 'page') {
      return undefined
    }

    const { body } = await this.artefacts.content(actor, id, latestVersion)

    return { html: body.toString('utf8'), width: SNAPSHOT_WIDTH, height: SNAPSHOT_HEIGHT }
  }

  private drawn({ html, width, height }: Omit<Artboard, 'id'>): Promise<Buffer> {
    const { browserUrl } = this.config

    if (!browserUrl) {
      throw unavailable('no_browser', 'Pictures of artboards need a browser. Set BROWSER_URL.')
    }

    return this.slots.run(() =>
      screenshot(
        browserUrl,
        html,
        within(width || ARTBOARD_WIDTH, MOST_SNAPSHOT_WIDTH),
        within(height || ARTBOARD_HEIGHT, MOST_SNAPSHOT_HEIGHT),
      ),
    )
  }
}
