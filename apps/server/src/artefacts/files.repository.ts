import { randomUUID } from 'node:crypto'
import { access, mkdir, readFile, rename, writeFile } from 'node:fs/promises'
import { join } from 'node:path'

import { Inject, Injectable } from '@nestjs/common'

import { notFound } from '../common/problem.js'
import { CONFIG, type Config } from '../config/config.js'
import { sha256Of } from './designs.js'

@Injectable()
export class FilesRepository {
  private readonly directory: string

  constructor(@Inject(CONFIG) config: Config) {
    this.directory = join(config.dataDir, 'files')
  }

  async save(content: Buffer): Promise<string> {
    const sha256 = sha256Of(content)
    const path = join(this.directory, sha256)

    if (!(await this.has(sha256))) {
      const partial = `${path}.${randomUUID()}.partial`
      await mkdir(this.directory, { recursive: true })
      await writeFile(partial, content)
      await rename(partial, path)
    }

    return sha256
  }

  has(sha256: string): Promise<boolean> {
    return access(join(this.directory, sha256)).then(
      () => true,
      () => false,
    )
  }

  async read(sha256: string): Promise<Buffer> {
    try {
      return await readFile(join(this.directory, sha256))
    } catch (error) {
      if (error instanceof Error && 'code' in error && error.code === 'ENOENT') {
        throw notFound('That content')
      }

      throw error
    }
  }
}
