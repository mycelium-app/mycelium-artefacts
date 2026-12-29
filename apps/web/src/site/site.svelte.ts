import type { SiteContents, SitePageContent } from '@artefacts/server/sites/sites.service'

import { ApiError, api, messageOf } from '../lib/api'
import { SITE_RELOAD_DELAY_MS, SITE_RETRY_MS } from '../lib/constants'
import type { Wire } from '../lib/wire'

export type Contents = Wire<SiteContents>
export type PageContent = Wire<SitePageContent>

class Site {
  contents = $state.raw<Contents>()
  error = $state<string>()
  changes = $state(0)

  private timer: ReturnType<typeof setTimeout> | undefined

  start(): void {
    void this.load()
    this.follow()
  }

  private async load(): Promise<void> {
    try {
      this.contents = await api.get<Contents>('/_site')
      this.error = undefined
      this.changes += 1
    } catch (error) {
      if (error instanceof ApiError && [401, 404].includes(error.status)) {
        location.reload()
      } else {
        this.error = messageOf(error)
      }
    }
  }

  private follow(): void {
    const stream = new EventSource('/_site/changes')
    let hasOpened = false

    stream.addEventListener('open', () => {
      if (hasOpened) {
        this.reloadSoon()
      }

      hasOpened = true
    })
    stream.addEventListener('message', () => this.reloadSoon())
    stream.addEventListener('error', () => {
      if (stream.readyState === EventSource.CLOSED) {
        setTimeout(() => {
          this.reloadSoon()
          this.follow()
        }, SITE_RETRY_MS)
      }
    })
  }

  private reloadSoon(): void {
    clearTimeout(this.timer)
    this.timer = setTimeout(() => void this.load(), SITE_RELOAD_DELAY_MS)
  }
}

export const site = new Site()
