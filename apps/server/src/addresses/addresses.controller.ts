import { Body, Controller, Get, Inject, Param, ParseUUIDPipe, Put } from '@nestjs/common'

import { type TargetKind, targetKind } from '../access/access.schemas.js'
import { CurrentPerson, type Person } from '../auth/actor.js'
import { type Address, type AddressChange, addressChange } from './addresses.schemas.js'
import { AddressesService } from './addresses.service.js'

@Controller('api/addresses')
export class AddressesController {
  constructor(@Inject(AddressesService) private readonly addresses: AddressesService) {}

  @Get(':kind/:id')
  get(
    @CurrentPerson() person: Person,
    @Param('kind', { schema: targetKind }) kind: TargetKind,
    @Param('id', ParseUUIDPipe) id: string,
  ): Promise<Address> {
    return this.addresses.get(person, { kind, id })
  }

  @Put(':kind/:id')
  update(
    @CurrentPerson() person: Person,
    @Param('kind', { schema: targetKind }) kind: TargetKind,
    @Param('id', ParseUUIDPipe) id: string,
    @Body({ schema: addressChange }) body: AddressChange,
  ): Promise<Address> {
    return this.addresses.update(person, { kind, id }, body)
  }
}
