import { GONE_CODE, LIVE_SYNC_MESSAGE, SIGNED_OUT_CODE } from '@artefacts/server/constants'
import { createDecoder, readVarUint } from 'lib0/decoding'
import { createEncoder, length, toUint8Array, writeVarUint } from 'lib0/encoding'
import { messageYjsSyncStep2, readSyncMessage, writeSyncStep1, writeUpdate } from 'y-protocols/sync'
import { Doc } from 'yjs'

import { signIn } from '../lib/api'
import { LIVE_RETRY_MS } from '../lib/constants'
import { liveAddress } from '../lib/live.svelte'

type Encoder = ReturnType<typeof createEncoder>

export class LivePage {
  readonly doc = new Doc()
  isLoaded = $state(false)
  isConnected = $state(false)
  private socket: WebSocket | undefined
  private retry: ReturnType<typeof setTimeout> | undefined
  private attempts = 0
  private isClosed = false

  constructor(private readonly id: string) {
    this.doc.on('update', (update: Uint8Array, origin: unknown) => {
      if (origin !== this) {
        this.send((encoder) => writeUpdate(encoder, update))
      }
    })
    this.connect()
  }

  close(): void {
    this.isClosed = true
    clearTimeout(this.retry)
    this.socket?.close()
    this.doc.destroy()
  }

  private connect(): void {
    const socket = new WebSocket(liveAddress(`/pages/${this.id}`))
    socket.binaryType = 'arraybuffer'
    socket.addEventListener('open', () => {
      this.attempts = 0
      this.isConnected = true
      this.send((encoder) => writeSyncStep1(encoder, this.doc))
    })
    socket.addEventListener('message', ({ data }) => this.receive(new Uint8Array(data as ArrayBuffer)))
    socket.addEventListener('close', ({ code }) => {
      this.isConnected = false

      if (code === SIGNED_OUT_CODE) {
        signIn()
      } else if (!this.isClosed && code !== GONE_CODE) {
        this.retry = setTimeout(
          () => this.connect(),
          LIVE_RETRY_MS[Math.min(this.attempts, LIVE_RETRY_MS.length - 1)],
        )
        this.attempts += 1
      }
    })
    this.socket = socket
  }

  private send(write: (encoder: Encoder) => void): void {
    const encoder = createEncoder()
    writeVarUint(encoder, LIVE_SYNC_MESSAGE)
    write(encoder)

    if (length(encoder) > 1 && this.socket?.readyState === WebSocket.OPEN) {
      this.socket.send(toUint8Array(encoder))
    }
  }

  private receive(data: Uint8Array): void {
    const decoder = createDecoder(data)

    if (readVarUint(decoder) !== LIVE_SYNC_MESSAGE) {
      return
    }

    this.send((encoder) => {
      if (readSyncMessage(decoder, encoder, this.doc, this) === messageYjsSyncStep2) {
        this.isLoaded = true
      }
    })
  }
}
