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

| Variable                        | Needed | Value                                                                              |
| ------------------------------- | ------ | ---------------------------------------------------------------------------------- |
| `ORIGIN`                        | yes    | `https://artefacts.example.com`                                                    |
| `PAGES_DOMAIN`                  | yes    | `pages.example.com`                                                                |
| `DATABASE_URL`                  | yes    | Postgres 18. The user owns the database                                            |
| `SESSION_SECRET`                | yes    | A random value of at least 32 characters                                           |
| `OIDC_ISSUER`, `OIDC_CLIENT_ID` | yes    | The identity provider and this app's client                                        |
| `OIDC_CLIENT_SECRET`            | no     | Only for a confidential client. PKCE is used either way                            |
| `BROWSER_URL`                   | no     | The browser below, such as `http://browser:9222`. Without it there are no previews |
| `PROMETHEUS_URL`                | no     | Where dashboards read their figures. Without it they show none                     |
| `MYCELIUM_URL`                  | no     | The Mycelium to import from. Without it the import is not offered                  |
| `SKIP_MIGRATIONS`               | no     | `true` starts without changing the database. The default changes it at start       |
| `PORT`                          | no     | 3000                                                                               |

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

1. Mycelium needs what [mycelium-export.md](mycelium-export.md) describes.
2. Set `PAGES_DOMAIN` to the domain that Mycelium's public links use now, and `MYCELIUM_URL` to Mycelium. The domain still leads to Mycelium.
3. Each person signs in to Artefacts and imports in Settings. Compare the counts and look at "Not imported".
4. Point the wildcard address at Artefacts. Links that people shared then open here. Until this step they open Mycelium's copies, which are read-only.
5. To go back, point the address at Mycelium again and lift its read-only switch. Changes made in Artefacts since then stay there only.
