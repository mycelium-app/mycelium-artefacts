import { readFileSync } from 'node:fs'
import { glob } from 'node:fs/promises'
import { createRequire } from 'node:module'
import { dirname, join } from 'node:path'

import type { Plugin } from 'vite'

const FONTS = 'assets/excalidraw'
const FONT_HOST = /`https:\/\/esm\.sh\/.*?\/dist\/prod\/`/

export function excalidrawFonts(): Plugin {
  const root = dirname(createRequire(import.meta.url).resolve('@excalidraw/excalidraw'))
  let isRedirected = false

  return {
    name: 'excalidraw-fonts',
    apply: 'build',
    transform: {
      filter: { id: /@excalidraw\/excalidraw\/dist\/prod\/.*\.js$/, code: FONT_HOST },
      handler(code) {
        isRedirected = true

        return { code: code.replace(FONT_HOST, () => `\`\${location.origin}/${FONTS}/\``), map: null }
      },
    },
    async generateBundle() {
      if (!isRedirected) {
        this.error('Excalidraw no longer names its font host where this build replaces it.')
      }

      for await (const path of glob('fonts/**/*.woff2', { cwd: root })) {
        this.emitFile({ type: 'asset', fileName: join(FONTS, path), source: readFileSync(join(root, path)) })
      }
    },
  }
}
