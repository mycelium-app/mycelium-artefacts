> <picture><source media="(prefers-color-scheme: dark)" srcset="https://raw.githubusercontent.com/mycelium-app/mycelium-artefacts/HEAD/docs/ai-x-dark.svg"><img align="left" width="72" height="72" alt="AI:X" src="docs/ai-x-light.svg"></picture>
> **This software is [AI made](https://0rwx.com/).**<br>
> This software is serving a relatively simple purpose, no stability issues found yet. It builds on existing solved problems from Mycelium (legacy). My confidence level of this project is 4/5.<br clear="left">

# Mycelium Artefacts

Artefacts and pages that people and their agents make together: designs, web pages, documents, slides, dashboards and files, with versions, comments and public links.

This is early software. Its API and settings can still change.

- `apps/server`: the service (NestJS, Postgres). It holds the API, the MCP server for agents, the live connections and the public sites.
- `apps/web`: the app and the site that visitors see (Svelte).
- `packages/page-format`: how a page is written as Markdown, shared by both.

## Run it

[docs/deploy.md](docs/deploy.md) describes the container, its settings and its addresses. Run one container for each database: live editing and the import keep their state in memory, so a second copy would lose changes.

## Work on it

Install [mise](https://mise.jdx.dev) and Docker, then:

```sh
mise install
pnpm install
mise run db:up
mise run check
mise run test
```

`mise run test-server` starts the real server with an empty database for the tests of another app. It prints one line of JSON with its `url` and the session `cookie` of an invented person, and stops on SIGTERM. It passes on `MYCELIUM_URL`, `PAGES_DOMAIN`, `BROWSER_URL`, `WEB_DIR` and `PORT`, and uses the Postgres at `TEST_DATABASE_ADMIN_URL`, or the one that `db:up` starts. With the full path of a built `apps/web/dist` as `WEB_DIR` it also serves the app, where a browser is signed in as another invented person.

The browser tests need a Chromium: `pnpm --filter @artefacts/web exec playwright-core install chromium-headless-shell`.

## Contracts with other apps

- [docs/app-api.md](docs/app-api.md): the API for an app that acts as the person, such as Workspaces
- [docs/signed-calls.md](docs/signed-calls.md): calls from an app that runs agents, such as Runtime
- [docs/instructions.md](docs/instructions.md): how that app follows the instructions for agents
- [docs/mycelium-export.md](docs/mycelium-export.md): what the import needs from Mycelium

## Licence

[WTFPL](LICENSE)
