import type { NestExpressApplication } from '@nestjs/platform-express'
import { json, type NextFunction, type Request, type Response } from 'express'

import { CONFIG, type Config } from './config/config.js'
import { ConnectionsService } from './connections/connections.service.js'
import { APP_GROUPS_PATH, MCP_PATH, MOST_JSON_BYTES, MOST_MCP_BYTES } from './constants.js'
import { forwardedHost } from './sites/forwarded-host.js'
import { SiteRoutes } from './sites/site-routes.js'
import { SitesService } from './sites/sites.service.js'
import { webFiles } from './web/web-files.js'

export function setUp(app: NestExpressApplication): void {
  const config = app.get<Config>(CONFIG)
  const sites = app.get(SitesService)
  const { router } = app.get(SiteRoutes)

  app.disable('x-powered-by')
  app.use(forwardedHost(sites, app.get(ConnectionsService)))
  app.use((request: Request, response: Response, next: NextFunction) => {
    if (sites.nameIn((request.headers.host ?? '').toLowerCase()) === undefined) {
      next()
    } else {
      router(request, response, next)
    }
  })
  app.use(webFiles(config.webDir, config.pdfjsDir))
  app.use([MCP_PATH, APP_GROUPS_PATH], json({ limit: MOST_MCP_BYTES }))
  app.useBodyParser('urlencoded', { extended: false })
  app.useBodyParser('json', { limit: MOST_JSON_BYTES })
}
