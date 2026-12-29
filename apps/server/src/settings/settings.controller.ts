import { Body, Controller, Get, Inject, Patch } from '@nestjs/common'

import { CurrentPerson, type Person } from '../auth/actor.js'
import { type Settings, type SettingsChange, settingsChange } from './settings.schemas.js'
import { SettingsService } from './settings.service.js'

@Controller('api/settings')
export class SettingsController {
  constructor(@Inject(SettingsService) private readonly settings: SettingsService) {}

  @Get()
  get(@CurrentPerson() person: Person): Promise<Settings> {
    return this.settings.get(person)
  }

  @Patch()
  update(
    @CurrentPerson() person: Person,
    @Body({ schema: settingsChange }) body: SettingsChange,
  ): Promise<Settings> {
    return this.settings.update(person, body)
  }
}
