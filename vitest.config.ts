import { defineConfig } from 'vitest/config'

const source = { ssr: { resolve: { conditions: ['artefacts-source', 'node'] } } }

export default defineConfig({
  test: {
    projects: [
      {
        test: {
          name: 'page-format',
          include: ['packages/page-format/src/**/*.spec.ts'],
          environment: 'node',
        },
      },
      {
        ...source,
        test: {
          name: 'server',
          include: ['apps/server/src/**/*.spec.ts'],
          environment: 'node',
          globalSetup: ['apps/server/src/testing/global-setup.ts'],
          setupFiles: ['apps/server/src/testing/setup.ts'],
        },
      },
      {
        ...source,
        test: { name: 'web', include: ['apps/web/src/**/*.spec.ts'], environment: 'node' },
      },
      {
        ...source,
        test: {
          name: 'browser',
          include: ['apps/web/e2e/**/*.spec.ts'],
          environment: 'node',
          globalSetup: ['apps/server/src/testing/global-setup.ts', 'apps/web/e2e/global-setup.ts'],
          setupFiles: ['apps/server/src/testing/setup.ts'],
          testTimeout: 20_000,
          hookTimeout: 40_000,
          expect: { poll: { timeout: 5000 } },
        },
      },
    ],
  },
})
