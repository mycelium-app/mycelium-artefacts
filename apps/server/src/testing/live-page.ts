import { parseMarkdown, toMarkdown } from '@artefacts/page-format/markdown'
import { schema } from '@artefacts/page-format/schema'
import { createDecoder, readVarUint } from 'lib0/decoding'
import { createEncoder, length, toUint8Array, writeVarUint } from 'lib0/encoding'
import type { WebSocket } from 'ws'
import { prosemirrorToYXmlFragment, yXmlFragmentToProseMirrorRootNode } from 'y-prosemirror'
import { readSyncMessage, writeSyncStep1, writeUpdate } from 'y-protocols/sync'
import { Doc } from 'yjs'

import { LIVE_SYNC_MESSAGE, PAGE_FRAGMENT } from '../constants.js'

export type LivePage = { text(): string; write(markdown: string): void; close(): void }

export function openLivePage(socket: WebSocket): LivePage {
  const doc = new Doc()
  const send = (write: (encoder: ReturnType<typeof createEncoder>) => void) => {
    const encoder = createEncoder()
    writeVarUint(encoder, LIVE_SYNC_MESSAGE)
    write(encoder)

    if (length(encoder) > 1) {
      socket.send(toUint8Array(encoder))
    }
  }

  socket.on('open', () => send((encoder) => writeSyncStep1(encoder, doc)))
  socket.on('message', (data: Buffer) => {
    const decoder = createDecoder(new Uint8Array(data))
    readVarUint(decoder)
    send((encoder) => readSyncMessage(decoder, encoder, doc, socket))
  })
  doc.on('update', (update: Uint8Array, origin: unknown) => {
    if (origin !== socket) {
      send((encoder) => writeUpdate(encoder, update))
    }
  })

  return {
    text: () => toMarkdown(yXmlFragmentToProseMirrorRootNode(doc.getXmlFragment(PAGE_FRAGMENT), schema)),
    write: (markdown) =>
      prosemirrorToYXmlFragment(parseMarkdown(markdown), doc.getXmlFragment(PAGE_FRAGMENT)),
    close: () => socket.close(),
  }
}
