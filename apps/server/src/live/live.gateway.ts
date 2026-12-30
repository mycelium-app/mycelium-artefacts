import type { IncomingMessage, Server } from 'node:http'
import type { Duplex } from 'node:stream'

import {
  type BeforeApplicationShutdown,
  Inject,
  Injectable,
  type OnApplicationBootstrap,
} from '@nestjs/common'
import { HttpAdapterHost } from '@nestjs/core'
import { filter } from 'rxjs'
import { type WebSocket, WebSocketServer } from 'ws'

import type { Person } from '../auth/actor.js'
import { AuthService } from '../auth/auth.service.js'
import { bearerOf, cookieOf } from '../auth/credentials.js'
import { Problem } from '../common/problem.js'
import { CONFIG, type Config } from '../config/config.js'
import { ConnectionsService } from '../connections/connections.service.js'
import {
  FAILED_CODE,
  FORWARDED_HOST_HEADER,
  GONE_CODE,
  LIVE_CHECK_MS,
  LIVE_INSTRUCTIONS_PATH,
  LIVE_PATH,
  MOST_JSON_BYTES,
  SESSION_COOKIE,
  SIGNED_OUT_CODE,
} from '../constants.js'
import { EventsService } from '../events/events.service.js'
import { InstructionsService } from '../instructions/instructions.service.js'
import { LivePages } from '../pages/live-pages.js'
import { PagesService } from '../pages/pages.service.js'

@Injectable()
export class LiveGateway implements OnApplicationBootstrap, BeforeApplicationShutdown {
  private readonly sockets = new WebSocketServer({ noServer: true, maxPayload: MOST_JSON_BYTES })

  constructor(
    @Inject(HttpAdapterHost) private readonly host: HttpAdapterHost,
    @Inject(CONFIG) private readonly config: Config,
    @Inject(AuthService) private readonly auth: AuthService,
    @Inject(ConnectionsService) private readonly connections: ConnectionsService,
    @Inject(PagesService) private readonly pages: PagesService,
    @Inject(LivePages) private readonly live: LivePages,
    @Inject(InstructionsService) private readonly instructions: InstructionsService,
    @Inject(EventsService) private readonly events: EventsService,
  ) {}

  onApplicationBootstrap(): void {
    const server = this.host.httpAdapter.getHttpServer() as Server
    server.on('upgrade', (request: IncomingMessage, stream: Duplex, head: Buffer) => {
      stream.on('error', () => stream.destroy())
      this.accept(request, stream, head).catch(() => refuse(stream, 503, 'Service Unavailable'))
    })
  }

  beforeApplicationShutdown(): void {
    this.sockets.clients.forEach((socket) => socket.terminate())
    this.sockets.close()
  }

  private async accept(request: IncomingMessage, stream: Duplex, head: Buffer): Promise<void> {
    const { pathname } = new URL(request.url ?? '/', this.config.origin)
    const pageId = new RegExp(`^${LIVE_PATH}/pages/([0-9a-f-]{36})$`).exec(pathname)?.[1]

    const isInstructions = pathname === LIVE_INSTRUCTIONS_PATH

    const isForSite = request.headers[FORWARDED_HOST_HEADER] !== undefined

    if (isForSite || (pathname !== LIVE_PATH && !pageId && !isInstructions)) {
      refuse(stream, 404, 'Not Found')

      return
    }

    const bearer = bearerOf(request.headers.authorization)

    if (isInstructions) {
      await this.acceptFollower(request, stream, head, bearer ?? '')

      return
    }

    if (!bearer && request.headers.origin !== new URL(this.config.origin).origin) {
      refuse(stream, 403, 'Forbidden')

      return
    }

    const findPerson = () =>
      bearer
        ? unlessRefused(this.connections.personOf(bearer))
        : this.auth.personOf(cookieOf(request, SESSION_COOKIE) ?? '')
    const person = await findPerson()

    if (!person) {
      refuse(stream, 401, 'Unauthorized')

      return
    }

    const isReadOnly = pageId ? await this.pages.isReadOnly(person, pageId).catch(() => undefined) : false

    if (isReadOnly === undefined) {
      refuse(stream, 404, 'Not Found')

      return
    }

    this.sockets.handleUpgrade(request, stream, head, (socket) => {
      this.keepSignedIn(socket, person, findPerson)

      if (pageId) {
        this.live.connect(person, pageId, socket, isReadOnly).catch(() => socket.close(GONE_CODE))
      } else {
        this.sendChanges(person, socket)
      }
    })
  }

  private async acceptFollower(
    request: IncomingMessage,
    stream: Duplex,
    head: Buffer,
    token: string,
  ): Promise<void> {
    const findFollower = () => unlessRefused(this.connections.followerOf(token))
    const follower = await findFollower()

    if (!follower) {
      refuse(stream, 401, 'Unauthorized')

      return
    }

    this.sockets.handleUpgrade(request, stream, head, (socket) => {
      this.keepSignedIn(socket, follower, findFollower)
      const sent = this.instructions.of(follower).subscribe({
        next: (text) => socket.send(text),
        error: () => socket.close(FAILED_CODE),
      })
      socket.on('close', () => sent.unsubscribe())
    })
  }

  private sendChanges(person: Person, socket: WebSocket): void {
    const changes = this.events.of(person.ownerId).subscribe((change) => socket.send(JSON.stringify(change)))
    socket.on('close', () => changes.unsubscribe())
  }

  private keepSignedIn(
    socket: WebSocket,
    { ownerId }: { ownerId: string },
    findHolder: () => Promise<{ ownerId: string } | undefined>,
  ): void {
    let isAlive = true
    const closeIfSignedOut = () => {
      findHolder().then(
        (holder) => holder ?? socket.close(SIGNED_OUT_CODE),
        () => undefined,
      )
    }

    const removals = this.events
      .of(ownerId)
      .pipe(filter((change) => change.type === 'connections'))
      .subscribe(closeIfSignedOut)
    closeIfSignedOut()
    socket.on('pong', () => (isAlive = true))
    socket.on('error', () => socket.terminate())

    const check = setInterval(() => {
      if (!isAlive) {
        socket.terminate()

        return
      }

      isAlive = false
      socket.ping()
      closeIfSignedOut()
    }, LIVE_CHECK_MS)
    socket.on('close', () => {
      clearInterval(check)
      removals.unsubscribe()
    })
  }
}

async function unlessRefused<Holder>(found: Promise<Holder>): Promise<Holder | undefined> {
  try {
    return await found
  } catch (error) {
    if (error instanceof Problem) {
      return undefined
    }

    throw error
  }
}

function refuse(stream: Duplex, status: number, reason: string): void {
  stream.end(`HTTP/1.1 ${status} ${reason}\r\nConnection: close\r\nContent-Length: 0\r\n\r\n`)
}
