import { randomUUID } from 'node:crypto'
import { mkdir, readFile, rename, stat, unlink, utimes, writeFile } from 'node:fs/promises'
import { join } from 'node:path'

import { Inject, Injectable } from '@nestjs/common'

import { notFound } from '../common/problem.js'
import { CONFIG, type Config } from '../config/config.js'
import { sha256Of } from './designs.js'

function isNoFile(error: unknown): boolean {
  return error instanceof Error && 'code' in error && error.code === 'ENOENT'
}

@Injectable()
export class FilesRepository {
  private readonly directory: string
  private readonly turns = new Map<string, Promise<void>>()

  constructor(@Inject(CONFIG) config: Config) {
    this.directory = join(config.dataDir, 'files')
  }

  save(content: Buffer): Promise<string> {
    const sha256 = sha256Of(content)

    return this.turn(sha256, async () => {
      if (!(await this.touch(sha256))) {
        const path = join(this.directory, sha256)
        const partial = `${path}.${randomUUID()}.partial`
        await mkdir(this.directory, { recursive: true })
        await writeFile(partial, content)
        await rename(partial, path)
      }

      return sha256
    })
  }

  has(sha256: string): Promise<boolean> {
    return this.turn(sha256, () => this.touch(sha256))
  }

  async read(sha256: string): Promise<Buffer> {
    try {
      return await readFile(join(this.directory, sha256))
    } catch (error) {
      if (isNoFile(error)) {
        throw notFound('That content')
      }

      throw error
    }
  }

  removeUnused(sha256: string, olderThan: Date): Promise<boolean> {
    return this.turn(sha256, async () => {
      const path = join(this.directory, sha256)

      try {
        const { mtime } = await stat(path)

        if (mtime > olderThan) {
          return false
        }

        await unlink(path)

        return true
      } catch (error) {
        if (isNoFile(error)) {
          return true
        }

        throw error
      }
    })
  }

  private async touch(sha256: string): Promise<boolean> {
    const path = join(this.directory, sha256)
    const now = new Date()

    try {
      await utimes(path, now, now)

      return true
    } catch (error) {
      if (isNoFile(error)) {
        return false
      }

      throw error
    }
  }

  private turn<Result>(sha256: string, work: () => Promise<Result>): Promise<Result> {
    const before = this.turns.get(sha256) ?? Promise.resolve()
    const done = before.then(work)
    const kept = done.then(
      () => undefined,
      () => undefined,
    )
    this.turns.set(sha256, kept)

    return done.finally(() => {
      if (this.turns.get(sha256) === kept) {
        this.turns.delete(sha256)
      }
    })
  }
}
