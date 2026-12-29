import { Controller, Get, Inject, Query, Req, Res } from '@nestjs/common'
import type { Request, Response } from 'express'
import { z } from 'zod'

import { AddressesService } from '../addresses/addresses.service.js'
import { Public } from '../auth/actor.js'
import { cookieOf } from '../auth/credentials.js'
import { SESSION_COOKIE } from '../constants.js'
import { SitesService } from './sites.service.js'

const entry = z.object({
  name: z.string().regex(/^[a-z0-9-]{1,63}$/),
  path: z.string().startsWith('/').default('/'),
})

@Controller('api/sites')
export class SitesController {
  constructor(
    @Inject(SitesService) private readonly sites: SitesService,
    @Inject(AddressesService) private readonly addresses: AddressesService,
  ) {}

  @Public()
  @Get('enter')
  async enter(
    @Query({ schema: entry }) { name, path }: z.infer<typeof entry>,
    @Req() request: Request,
    @Res() response: Response,
  ): Promise<void> {
    const ticket = await this.sites.ticketFor(name, cookieOf(request, SESSION_COOKIE) ?? '')

    if (!ticket) {
      response.redirect(`/api/auth/sign-in?${new URLSearchParams({ next: request.originalUrl })}`)

      return
    }

    response.redirect(`${this.addresses.urlOf(name)}/_enter?${new URLSearchParams({ ticket, path })}`)
  }
}
