import type { Request } from 'express'

import { MOST_UPLOAD_BYTES, UPLOAD_MEDIA_TYPE } from '../constants.js'
import { badRequest, Problem } from './problem.js'

export async function uploadOf(request: Request): Promise<Buffer> {
  if (!request.is(UPLOAD_MEDIA_TYPE)) {
    throw badRequest('upload_type', `Send the content with the type ${UPLOAD_MEDIA_TYPE}.`)
  }

  const chunks: Buffer[] = []
  let size = 0

  for await (const chunk of request) {
    chunks.push(chunk)
    size += chunk.length

    if (size > MOST_UPLOAD_BYTES) {
      throw new Problem(413, 'too_large', 'The upload is larger than 40 MB. Send a smaller file.')
    }
  }

  return Buffer.concat(chunks)
}
