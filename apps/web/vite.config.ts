import { svelte } from '@sveltejs/vite-plugin-svelte'
import { defineConfig } from 'vite'

import { excalidrawFonts } from './excalidraw-fonts.ts'

const server = process.env['SERVER_URL'] ?? 'http://127.0.0.1:3000'

export default defineConfig({
  plugins: [svelte(), excalidrawFonts()],
  resolve: { conditions: ['artefacts-source', 'svelte', 'module', 'browser', 'development|production'] },
  build: {
    rollupOptions: { input: { index: 'index.html', site: 'site.html' } },
    chunkSizeWarningLimit: 1500,
  },
  server: {
    proxy: {
      '/api': { target: server, ws: true },
      '/oauth/(register|token)': server,
      '/pdfjs': server,
    },
  },
})
