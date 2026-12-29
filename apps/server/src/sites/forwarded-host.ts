import type { NextFunction, Request, RequestHandler, Response } from 'express'

import type { ConnectionsService } from '../connections/connections.service.js'
import { FORWARDED_BY_HEADER, FORWARDED_HOST_HEADER } from '../constants.js'
import { sendNotice } from './notice.js'
import type { SitesService } from './sites.service.js'

export function forwardedHost(sites: SitesService, connections: ConnectionsService): RequestHandler {
  return async (request: Request, response: Response, next: NextFunction) => {
    const host = request.header(FORWARDED_HOST_HEADER)?.toLowerCase()
    const token = request.header(FORWARDED_BY_HEADER) ?? ''
    delete request.headers[FORWARDED_HOST_HEADER]
    delete request.headers[FORWARDED_BY_HEADER]

    if (host === undefined) {
      next()
    } else if (sites.nameIn(host) !== undefined && (await connections.isMycelium(token))) {
      request.headers.host = host
      next()
    } else {
      sendNotice(response, 403, 'This page is not available', 'Mycelium has to connect to Artefacts again.')
    }
  }
}
