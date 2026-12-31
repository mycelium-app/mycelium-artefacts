import {
  type BeforeApplicationShutdown,
  Inject,
  Injectable,
  Logger,
  type OnApplicationBootstrap,
} from '@nestjs/common'

import { AccessService } from '../access/access.service.js'
import { FilesRepository } from '../artefacts/files.repository.js'
import type { Person } from '../auth/actor.js'
import { PeopleRepository } from '../auth/people.repository.js'
import { BootService } from '../boot/boot.service.js'
import { CLOCK, type Clock } from '../common/clock.js'
import { PAUSE, type Pause } from '../common/pause.js'
import { conflict, notFound } from '../common/problem.js'
import {
  RETENTION_BATCH_PAUSE_MS,
  RETENTION_BATCH_VERSIONS,
  RETENTION_EVERY_MS,
  RETENTION_FILES_AT_ONCE,
  RETENTION_FIRST_DELAY_MS,
  RETENTION_UNUSED_MS,
} from '../constants.js'
import { EventsService } from '../events/events.service.js'
import { type ItemWithOlder, RetentionRepository, type VersionKind } from './retention.repository.js'
import {
  type GeneralChange,
  type ItemChange,
  keepsAtLeast,
  type RuleCount,
  type VersionRule,
} from './retention.schemas.js'

const NAMES = { artefact: 'That artefact', page: 'That page' } as const

@Injectable()
export class RetentionService implements OnApplicationBootstrap, BeforeApplicationShutdown {
  private readonly logger = new Logger('Retention')
  private first: NodeJS.Timeout | undefined
  private every: NodeJS.Timeout | undefined
  private running: Promise<void> | undefined
  private queued: Promise<void> | undefined
  private isStopping = false

  constructor(
    @Inject(RetentionRepository) private readonly retention: RetentionRepository,
    @Inject(PeopleRepository) private readonly people: PeopleRepository,
    @Inject(FilesRepository) private readonly files: FilesRepository,
    @Inject(AccessService) private readonly access: AccessService,
    @Inject(EventsService) private readonly events: EventsService,
    @Inject(BootService) private readonly boot: BootService,
    @Inject(CLOCK) private readonly clock: Clock,
    @Inject(PAUSE) private readonly pause: Pause,
  ) {}

  onApplicationBootstrap(): void {
    this.first = setTimeout(() => void this.tick(), RETENTION_FIRST_DELAY_MS)
    this.every = setInterval(() => void this.tick(), RETENTION_EVERY_MS)
    this.first.unref()
    this.every.unref()
  }

  async beforeApplicationShutdown(): Promise<void> {
    this.isStopping = true
    clearTimeout(this.first)
    clearInterval(this.every)
    await this.running
  }

  async olderForGeneral(person: Person, rule: VersionRule | undefined): Promise<RuleCount> {
    const { versionsToKeep } = await this.people.settings(person.ownerId)

    return this.retention.countGeneral(person.ownerId, rule ?? versionsToKeep, this.clock.now())
  }

  async olderForItem(
    person: Person,
    kind: VersionKind,
    id: string,
    rule: VersionRule | undefined,
  ): Promise<RuleCount> {
    await this.access.require(person, { kind, id }, 'edit')

    const own = await this.retention.ownRule(kind, id)

    if (own === undefined) {
      throw notFound(NAMES[kind])
    }

    const current = own ?? (await this.people.settings(person.ownerId)).versionsToKeep

    return this.retention.countItem(kind, id, rule ?? current, this.clock.now())
  }

  async setGeneral(person: Person, change: GeneralChange): Promise<void> {
    const current = (await this.people.settings(person.ownerId)).versionsToKeep
    const count = await this.retention.countGeneral(person.ownerId, change.rule, this.clock.now())

    this.refuseIfItDeletes(change.rule, current, count, change.confirmed)

    await this.people.updateSettings(person.ownerId, { versionsToKeep: change.rule })
    this.events.announce(person.ownerId, { type: 'settings' })
    void this.cleanUp()
  }

  async setOwn(person: Person, kind: VersionKind, id: string, change: ItemChange): Promise<void> {
    await this.access.require(person, { kind, id }, 'edit')

    const own = await this.retention.ownRule(kind, id)

    if (own === undefined) {
      throw notFound(NAMES[kind])
    }

    const general = (await this.people.settings(person.ownerId)).versionsToKeep
    const next = change.rule ?? general
    const count = await this.retention.countItem(kind, id, next, this.clock.now())

    this.refuseIfItDeletes(next, own ?? general, count, change.confirmed)

    await this.retention.setOwn(kind, id, change.rule)
    this.events.announce(person.ownerId, { type: kind, id })
    void this.cleanUp()
  }

  cleanUp(): Promise<void> {
    if (this.running) {
      this.queued ??= this.running.then(() => {
        this.queued = undefined

        return this.cleanUp()
      })

      return this.queued
    }

    this.running = this.pass().finally(() => {
      this.running = undefined
    })

    return this.running
  }

  private async tick(): Promise<void> {
    if (this.boot.status.ready) {
      await this.cleanUp()
    }
  }

  private refuseIfItDeletes(
    next: VersionRule,
    current: VersionRule,
    count: RuleCount,
    confirmed: boolean,
  ): void {
    if (confirmed || count.versions === 0 || keepsAtLeast(next, current)) {
      return
    }

    const versions = count.versions === 1 ? 'version' : 'versions'

    throw conflict(
      'versions_would_be_deleted',
      `This rule deletes ${count.versions} older ${versions} now. Send it again with confirmed: true to delete them.`,
    )
  }

  private async pass(): Promise<void> {
    if (this.isStopping) {
      return
    }

    try {
      const now = this.clock.now()

      for (const item of await this.retention.listWithOlder(now)) {
        if (this.isStopping) {
          return
        }

        await this.deleteOlder(item, now)
      }

      await this.removeUnused(now)
    } catch (error) {
      this.logger.error(`Cleaning up older versions failed. ${String(error)}`)
    }
  }

  private async deleteOlder({ kind, id, ownerId }: ItemWithOlder, now: Date): Promise<void> {
    const read = (sha256: string) => this.files.read(sha256)

    try {
      let count = await this.retention.deleteOlder(kind, id, now, RETENTION_BATCH_VERSIONS, read)
      let deleted = 0

      while (count === RETENTION_BATCH_VERSIONS && !this.isStopping) {
        deleted += count
        await this.pause(RETENTION_BATCH_PAUSE_MS)
        count = await this.retention.deleteOlder(kind, id, now, RETENTION_BATCH_VERSIONS, read)
      }

      if (deleted + count > 0) {
        this.events.announce(ownerId, { type: kind, id })
      }
    } catch (error) {
      this.logger.error(`Older versions of ${kind} ${id} were not deleted. ${String(error)}`)
    }
  }

  private async removeUnused(now: Date): Promise<void> {
    const olderThan = new Date(now.getTime() - RETENTION_UNUSED_MS)

    try {
      while (!this.isStopping) {
        const unused = await this.retention.listUnused(olderThan, RETENTION_FILES_AT_ONCE)
        let removed = 0

        for (const sha256 of unused) {
          if (await this.isGone(sha256, olderThan)) {
            await this.retention.forget(sha256, olderThan)
            removed += 1
          }
        }

        if (removed === 0) {
          return
        }

        await this.pause(RETENTION_BATCH_PAUSE_MS)
      }
    } catch (error) {
      this.logger.error(`Unused files were not removed. ${String(error)}`)
    }
  }

  private async isGone(sha256: string, olderThan: Date): Promise<boolean> {
    if (await this.retention.isUsed(sha256)) {
      return true
    }

    return this.files.removeUnused(sha256, olderThan)
  }
}
