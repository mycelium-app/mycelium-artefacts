import { SIGNED_OUT_CODE } from '@artefacts/server/constants'

import { signIn } from './api'
import { LIVE_RETRY_MS } from './constants'
import type { Change } from './wire'

type Listener = (change: Change | 'reconnected') => void

export function liveAddress(path: string): string {
  return `${location.origin.replace(/^http/, 'ws')}/api/live${path}`
}

class Live {
  private readonly listeners = new Set<Listener>()
  private attempts = 0
  private hasConnected = false

  start(): void {
    const socket = new WebSocket(liveAddress(''))

    socket.addEventListener('open', () => {
      this.attempts = 0

      if (this.hasConnected) {
        this.tell('reconnected')
      }

      this.hasConnected = true
    })
    socket.addEventListener('message', ({ data }) => this.tell(JSON.parse(String(data)) as Change))
    socket.addEventListener('close', ({ code }) => {
      if (code === SIGNED_OUT_CODE) {
        signIn()

        return
      }

      setTimeout(() => this.start(), LIVE_RETRY_MS[Math.min(this.attempts, LIVE_RETRY_MS.length - 1)])
      this.attempts += 1
    })
  }

  listen(listener: Listener): () => void {
    this.listeners.add(listener)

    return () => this.listeners.delete(listener)
  }

  private tell(change: Change | 'reconnected'): void {
    this.listeners.forEach((listener) => listener(change))
  }
}

export const live = new Live()
