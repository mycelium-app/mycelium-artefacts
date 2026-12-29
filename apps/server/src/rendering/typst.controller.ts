import { Body, Controller, HttpCode, Inject, Post } from '@nestjs/common'
import { z } from 'zod'

import { type TypstPreview, TypstService } from './typst.service.js'

const typstSource = z.object({ source: z.string() })

@Controller('api/typst')
export class TypstController {
  constructor(@Inject(TypstService) private readonly typst: TypstService) {}

  @Post()
  @HttpCode(200)
  preview(@Body({ schema: typstSource }) { source }: z.infer<typeof typstSource>): Promise<TypstPreview> {
    return this.typst.preview(source)
  }
}
