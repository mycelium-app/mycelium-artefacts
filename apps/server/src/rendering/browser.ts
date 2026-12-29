import { lookup } from 'node:dns/promises'
import { isIP } from 'node:net'

import { type Browser, connect } from 'puppeteer-core'

import { SNAPSHOT_SCALE, SNAPSHOT_SETTLE_MS, SNAPSHOT_TIMEOUT_MS } from '../constants.js'

async function reachable(address: string): Promise<string> {
  const url = new URL(address)

  if (!isIP(url.hostname)) {
    const found = await lookup(url.hostname, { family: 4 })
    url.hostname = found.address
  }

  return url.href
}

async function draw(browser: Browser, html: string, width: number, height: number): Promise<Buffer> {
  const context = await browser.createBrowserContext()

  try {
    const page = await context.newPage()
    await page.setViewport({ width, height, deviceScaleFactor: SNAPSHOT_SCALE })
    await page.setRequestInterception(true)
    page.on('request', (request) => {
      const isLocal = request.url().startsWith('data:') || request.url() === 'about:blank'
      const answered = isLocal ? request.continue() : request.abort('blockedbyclient')
      answered.catch(() => undefined)
    })
    await page.setContent(html, { waitUntil: 'load', timeout: SNAPSHOT_TIMEOUT_MS })
    await Promise.race([
      page.evaluate('document.fonts.ready.then(() => true)'),
      new Promise((resolve) => setTimeout(resolve, SNAPSHOT_SETTLE_MS)),
    ])

    return Buffer.from(await page.screenshot({ type: 'png' }))
  } finally {
    await context.close().catch(() => undefined)
  }
}

export async function screenshot(
  browserUrl: string,
  html: string,
  width: number,
  height: number,
): Promise<Buffer> {
  const browser = await connect({ browserURL: await reachable(browserUrl), defaultViewport: null })
  const drawn = draw(browser, html, width, height)

  try {
    return await Promise.race([
      drawn,
      new Promise<never>((_, reject) =>
        setTimeout(() => reject(new Error('The snapshot took longer than 15 seconds')), SNAPSHOT_TIMEOUT_MS),
      ),
    ])
  } finally {
    drawn.catch(() => undefined)
    await browser.disconnect()
  }
}
