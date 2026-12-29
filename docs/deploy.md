# Deploying Artefacts

One container on port 3000, a Postgres database, a volume, and optionally a browser that draws previews. Examples use `artefacts.example.com` for the app and `pages.example.com` for public links.

## Addresses

| Address                 | Serves                                                                                                                                                        |
| ----------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `artefacts.example.com` | The app, the API, MCP at `/mcp` and sign-in                                                                                                                   |
| `*.pages.example.com`   | Public links, one name for each. It needs a wildcard DNS record and a wildcard certificate, which a certificate authority issues only through a DNS challenge |

Both go to the same container and port. The proxy ends HTTPS, passes the `Host` header on unchanged, allows WebSockets, and accepts request bodies up to 42 MB.

Public links run scripts that agents wrote. Keep them on a domain that shares no cookies with anything else: never use a parent of the app's own host, and prefer a separate registered domain. The server refuses to start when `PAGES_DOMAIN` contains the host of `ORIGIN`.

## Settings

| Variable                        | Needed | Value                                                                                            |
| ------------------------------- | ------ | ------------------------------------------------------------------------------------------------ |
| `ORIGIN`                        | yes    | `https://artefacts.example.com`                                                                  |
| `PAGES_DOMAIN`                  | yes    | `pages.example.com`                                                                              |
| `DATABASE_URL`                  | yes    | Postgres 18. The user owns the database                                                          |
| `SESSION_SECRET`                | yes    | A random value of at least 32 characters                                                         |
| `OIDC_ISSUER`, `OIDC_CLIENT_ID` | yes    | The identity provider, exactly as it names itself (keep a trailing slash), and this app's client |
| `OIDC_CLIENT_SECRET`            | no     | Only for a confidential client. PKCE is used either way                                          |
| `BROWSER_URL`                   | no     | The browser below, such as `http://browser:9222`. Without it there are no previews               |
| `PROMETHEUS_URL`                | no     | Where dashboards read their figures. Without it they show none                                   |
| `MYCELIUM_URL`                  | no     | The Mycelium to import from and to connect. Without it neither works                             |
| `SKIP_MIGRATIONS`               | no     | `true` starts without changing the database. The default changes it at start                     |
| `PORT`                          | no     | 3000                                                                                             |

The client at the identity provider has the redirect address `https://artefacts.example.com/api/auth/callback` and the scopes `openid profile`. Everyone whom the provider lets in gets an account of their own, so allow only the people who may use Artefacts.

## Data

The volume at `/data` holds every file, and Postgres everything else. Back up both, the database first. The container runs as user 1000, which must be able to write to `/data`.

## Health

- `/healthz` answers 200 while the process runs. Restart on this one.
- `/readyz` answers 503 until the database has been brought up to date and can be reached. Send traffic on this one. When a migration fails, the process stays up and the reason is at the top of the log.

Run one container. A new version stops the old one first, which saves what people are typing within 10 seconds.

## The browser for previews

Use `chromedp/headless-shell`. It opens HTML that agents wrote, so give it a network of its own that has only it and Artefacts, no way to the internet, and no published port:

```yaml
services:
  artefacts:
    image: artefacts
    environment:
      BROWSER_URL: http://browser:9222
    networks: [default, previews]
    volumes: [files:/data]
  browser:
    image: chromedp/headless-shell:156.0.8078.48
    networks: [previews]
    restart: unless-stopped
networks:
  previews:
    internal: true
volumes:
  files:
```

## Moving over from Mycelium

Mycelium does the move itself, in Settings, Mycelium Next Migration. It connects to Artefacts, imports everything and then uses Artefacts for its agents.

Set two things on the Artefacts server first:

- `MYCELIUM_URL`: the address people open Mycelium at, such as `https://mycelium.example.com`. Only that Mycelium can connect.
- `PAGES_DOMAIN`: the domain of Mycelium's public links. It keeps leading to Mycelium, which passes each request on to Artefacts once it uses Artefacts, see [app-api.md](app-api.md#public-pages-that-mycelium-passes-on). No DNS change is needed.

Links that people shared then open the same thing in Artefacts, at the same address. Until Mycelium passes requests on, public links made in Artefacts do not open. The wildcard address can lead straight to Artefacts later.

Going back is in the same place in Mycelium. Changes made in Artefacts stay there.
