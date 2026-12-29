import type { Response } from 'express'

import type { Content } from './artefacts.schemas.js'

export function sendContent(response: Response, content: Content): void {
  const isText = content.mediaType.startsWith('text/')

  response
    .set({
      'Content-Type': isText ? `${content.mediaType}; charset=utf-8` : content.mediaType,
      'Cache-Control': 'private, no-cache',
      ETag: `"${content.sha256}"`,
      'X-Content-Type-Options': 'nosniff',
      'Content-Security-Policy': 'sandbox',
    })
    .send(content.body)
}
