import { parseMarkdown, toMarkdown } from '@artefacts/page-format/markdown'
import { schema } from '@artefacts/page-format/schema'
import { type BeforeApplicationShutdown, Inject, Injectable, Logger } from '@nestjs/common'
import { createDecoder, readVarUint } from 'lib0/decoding'
import { createEncoder, length, toUint8Array, writeVarUint } from 'lib0/encoding'
import type { Node } from 'prosemirror-model'
import type { WebSocket } from 'ws'
import { prosemirrorToYXmlFragment, yXmlFragmentToProseMirrorRootNode } from 'y-prosemirror'
import { messageYjsSyncStep1, readSyncMessage, writeSyncStep1, writeUpdate } from 'y-protocols/sync'
import { applyUpdate, Doc, encodeStateAsUpdate } from 'yjs'

import type { Person } from '../auth/actor.js'
import { CLOCK, type Clock } from '../common/clock.js'
import { notFound } from '../common/problem.js'
import {
  GONE_CODE,
  INVALID_DATA_CODE,
  LIVE_SYNC_MESSAGE,
  PAGE_FRAGMENT,
  PAGE_SAVE_DELAY_MS,
} from '../constants.js'
import { EventsService } from '../events/events.service.js'
import { type Author, PagesRepository } from './pages.repository.js'

type Room = {
  id: string
  ownerId: string
  doc: Doc
  sockets: Map<WebSocket, Author>
  unsavedBy: Author | undefined
  timer: NodeJS.Timeout | undefined
  work: Promise<unknown>
  users: number
}

export type PageEdit = { title?: string | undefined; page?: (current: Node) => Node }

export function documentOf(body: string): Buffer {
  const doc = new Doc()
  prosemirrorToYXmlFragment(parseMarkdown(body), doc.getXmlFragment(PAGE_FRAGMENT))

  return Buffer.from(encodeStateAsUpdate(doc))
}

function pageIn(doc: Doc): Node {
  const page = yXmlFragmentToProseMirrorRootNode(doc.getXmlFragment(PAGE_FRAGMENT), schema)

  return page.childCount > 0 ? page : parseMarkdown('')
}

@Injectable()
export class LivePages implements BeforeApplicationShutdown {
  private readonly rooms = new Map<string, Promise<Room>>()
  private readonly logger = new Logger('LivePages')

  constructor(
    @Inject(PagesRepository) private readonly pages: PagesRepository,
    @Inject(EventsService) private readonly events: EventsService,
    @Inject(CLOCK) private readonly clock: Clock,
  ) {}

  async connect(person: Person, id: string, socket: WebSocket, isReadOnly: boolean): Promise<void> {
    const early: Uint8Array[] = []
    const keep = (data: Uint8Array) => early.push(data)
    socket.on('message', keep)

    const room = await this.enter(id)

    if (socket.readyState !== socket.OPEN) {
      this.leave(room)

      return
    }

    const receive = (data: Uint8Array) => {
      try {
        this.receive(room, socket, new Uint8Array(data), isReadOnly)
      } catch {
        socket.close(INVALID_DATA_CODE)
      }
    }

    room.sockets.set(socket, { authorKind: 'person', authorName: person.name })
    socket.off('message', keep)
    socket.on('message', receive)
    socket.on('close', () => {
      room.sockets.delete(socket)
      this.leave(room)
    })

    const hello = createEncoder()
    writeVarUint(hello, LIVE_SYNC_MESSAGE)
    writeSyncStep1(hello, room.doc)
    socket.send(toUint8Array(hello))
    early.forEach(receive)
  }

  async edit(id: string, author: Author, { title, page }: PageEdit): Promise<void> {
    const room = await this.enter(id)

    try {
      await this.inTurn(room, async () => {
        while (room.unsavedBy) {
          await this.save(room)
        }

        if (page) {
          const next = page(pageIn(room.doc))
          room.doc.transact(() => {
            prosemirrorToYXmlFragment(next, room.doc.getXmlFragment(PAGE_FRAGMENT))
          }, this)
        }

        room.unsavedBy = author
        await this.save(room, title)
      })
    } finally {
      this.leave(room)
    }
  }

  async flush(id: string): Promise<void> {
    const opening = this.rooms.get(id)

    if (opening) {
      const room = await opening
      await this.inTurn(room, () => this.save(room))
    }
  }

  async closeMissing(): Promise<void> {
    const ids = [...this.rooms.keys()]
    const existing = await this.pages.existing(ids)

    for (const id of ids.filter((each) => !existing.has(each))) {
      const room = await this.rooms.get(id)
      this.rooms.delete(id)
      clearTimeout(room?.timer)
      room?.sockets.forEach((_, socket) => socket.close(GONE_CODE))
    }
  }

  async beforeApplicationShutdown(): Promise<void> {
    await Promise.all([...this.rooms.keys()].map((id) => this.flush(id)))
  }

  private async enter(id: string): Promise<Room> {
    const opening = this.rooms.get(id) ?? this.open(id)
    this.rooms.set(id, opening)

    const room = await opening.catch((error: unknown) => {
      this.rooms.delete(id)

      throw error
    })

    if (this.rooms.get(id) !== opening) {
      return this.enter(id)
    }

    room.users += 1

    return room
  }

  private leave(room: Room): void {
    room.users -= 1
    this.closeUnused(room)
  }

  private closeUnused(room: Room): void {
    if (room.users === 0 && !room.unsavedBy) {
      clearTimeout(room.timer)
      this.rooms.delete(room.id)
      room.doc.destroy()
    }
  }

  private receive(room: Room, socket: WebSocket, data: Uint8Array, isReadOnly: boolean): void {
    const decoder = createDecoder(data)
    const isSync = readVarUint(decoder) === LIVE_SYNC_MESSAGE
    const isRequest = data[1] === messageYjsSyncStep1

    if (!isSync || (isReadOnly && !isRequest)) {
      return
    }

    const encoder = createEncoder()
    writeVarUint(encoder, LIVE_SYNC_MESSAGE)
    readSyncMessage(decoder, encoder, room.doc, socket)

    if (length(encoder) > 1) {
      socket.send(toUint8Array(encoder))
    }
  }

  private async open(id: string): Promise<Room> {
    const stored = await this.pages.stored(id)

    if (!stored) {
      throw notFound('That page')
    }

    const doc = new Doc()
    applyUpdate(doc, stored.document ?? documentOf(stored.body))

    const room: Room = {
      id,
      ownerId: stored.ownerId,
      doc,
      sockets: new Map(),
      unsavedBy: undefined,
      timer: undefined,
      work: Promise.resolve(),
      users: 0,
    }

    doc.on('update', (update: Uint8Array, origin: unknown) => {
      const encoder = createEncoder()
      writeVarUint(encoder, LIVE_SYNC_MESSAGE)
      writeUpdate(encoder, update)
      const message = toUint8Array(encoder)

      for (const socket of room.sockets.keys()) {
        if (socket !== origin) {
          socket.send(message)
        }
      }

      const author = room.sockets.get(origin as WebSocket)

      if (author) {
        room.unsavedBy = author
        this.saveSoon(room)
      }
    })

    return room
  }

  private inTurn<Result>(room: Room, work: () => Promise<Result>): Promise<Result> {
    const result = room.work.then(work)
    room.work = result.catch(() => undefined)

    return result
  }

  private saveSoon(room: Room): void {
    room.timer ??= setTimeout(() => {
      room.timer = undefined
      this.inTurn(room, () => this.save(room)).then(
        () => this.closeUnused(room),
        (error: unknown) =>
          this.logger.error(`Page ${room.id} was not saved. It is tried again. ${String(error)}`),
      )
    }, PAGE_SAVE_DELAY_MS)
  }

  private async save(room: Room, title?: string): Promise<void> {
    const author = room.unsavedBy

    if (!author) {
      return
    }

    room.unsavedBy = undefined

    try {
      await this.pages.save(
        room.id,
        { title, body: toMarkdown(pageIn(room.doc)), document: Buffer.from(encodeStateAsUpdate(room.doc)) },
        author,
        this.clock.now(),
      )
    } catch (error) {
      room.unsavedBy ??= author
      this.saveSoon(room)

      throw error
    }

    const [page] = await this.pages.list(room.ownerId, { id: room.id })

    if (page) {
      this.events.announce(room.ownerId, { type: 'page', id: room.id, version: page.version })
    }
  }
}
