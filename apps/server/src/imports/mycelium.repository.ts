import { Inject, Injectable } from '@nestjs/common'
import { z } from 'zod'

import { unavailable } from '../common/problem.js'
import { CONFIG, type Config } from '../config/config.js'
import { MYCELIUM_TIMEOUT_MS } from '../constants.js'
import { type MyceliumExport, myceliumExport } from './imports.schemas.js'

@Injectable()
export class MyceliumRepository {
  constructor(@Inject(CONFIG) private readonly config: Config) {}

  async read(accessToken: string): Promise<MyceliumExport> {
    return this.answer(await this.send('GET', 'export', { accessToken }), myceliumExport)
  }

  async file(accessToken: string, sha256: string): Promise<Buffer | undefined> {
    const response = await this.send('GET', `export/files/${sha256}`, { accessToken })

    if (response.status === 404) {
      return undefined
    }

    this.requireOk(response)

    return Buffer.from(await response.arrayBuffer())
  }

  async setReadOnly(accessToken: string, isReadOnly: boolean): Promise<void> {
    this.requireOk(
      await this.send('PUT', 'export/read-only', { accessToken, body: { read_only: isReadOnly } }),
    )
  }

  private async answer<Value>(response: Response, schema: z.ZodType<Value>): Promise<Value> {
    this.requireOk(response)

    const parsed = schema.safeParse(await response.json().catch(() => undefined))

    if (!parsed.success) {
      throw unavailable(
        'mycelium_answer_invalid',
        `Mycelium sent an answer that Artefacts cannot read (${parsed.error.issues[0]?.path.join('.')}).`,
      )
    }

    return parsed.data
  }

  private requireOk(response: Response): void {
    if (response.status === 401 || response.status === 403) {
      throw unavailable('mycelium_signed_out', 'Mycelium no longer allows this import. Start it again.')
    }

    if (!response.ok) {
      throw unavailable('mycelium_failed', `Mycelium answered with an error (${response.status}). Try again.`)
    }
  }

  private send(
    method: 'GET' | 'PUT',
    path: string,
    { body, accessToken }: { body?: object; accessToken: string },
  ): Promise<Response> {
    return fetch(`${this.config.myceliumUrl}/api/v1/${path}`, {
      method,
      headers: {
        ...(body ? { 'Content-Type': 'application/json' } : {}),
        Authorization: `Bearer ${accessToken}`,
      },
      ...(body ? { body: JSON.stringify(body) } : {}),
      redirect: 'error',
      signal: AbortSignal.timeout(MYCELIUM_TIMEOUT_MS),
    }).catch(() => {
      throw unavailable(
        'mycelium_unreachable',
        'Mycelium cannot be reached. Check that it runs, then try again.',
      )
    })
  }
}
