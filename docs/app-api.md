# API for apps

How an app that shows artefacts to a person, such as Mycelium Workspaces, lists, reads, changes and shares them, and follows changes. An app that runs agents uses MCP at `/mcp` instead: see [signed-calls.md](signed-calls.md).

The requests here stay as they are. A new version of the service can add requests and fields, so ignore a field the app does not know.

All addresses are on the origin of the Artefacts service. IDs are UUIDs and times are RFC 3339 in UTC.

## Signing in

The app sends `Authorization: Bearer <token>` with every request. The token belongs to a connection that acts as the person: it can do everything the person can, so keep it where agents cannot read it.

Only the built-in clients `workspaces`, `mycelium` and `runtime` get a connection that acts as the person. The last two differ in what [Mycelium](#mycelium) and [Mycelium Runtime](#mycelium-runtime) describe. `workspaces` signs in through the person's browser, with OAuth 2.1, an authorization code and PKCE. It has no secret and does not register.

1. Listen on a free port of the loopback address, at `http://127.0.0.1:<port>/callback` or `http://[::1]:<port>/callback`. Any other host or path is refused. `localhost` is refused too.
2. Open `<origin>/oauth/authorize` in the person's browser with these parameters:

   | Parameter               | Value                                                                        |
   | ----------------------- | ---------------------------------------------------------------------------- |
   | `response_type`         | `code`                                                                       |
   | `client_id`             | `workspaces`                                                                 |
   | `redirect_uri`          | The address from step 1                                                      |
   | `code_challenge`        | The base64url SHA-256 hash of the code verifier                              |
   | `code_challenge_method` | `S256`                                                                       |
   | `state`                 | A random value                                                               |
   | `device`                | Optional. The computer's name, up to 60 characters: "Workspaces on _device_" |

3. The person signs in and chooses Allow or Cancel. The browser opens `redirect_uri` with `state` and `iss`, and either `code` or `error=access_denied`. Check that `state` is the one sent and `iss` is the origin.
4. Within 10 minutes, send `POST <origin>/oauth/token` as `application/x-www-form-urlencoded` with `grant_type=authorization_code`, `code`, `client_id`, `redirect_uri` and `code_verifier`. The answer is `{"access_token": "...", "token_type": "Bearer"}`. A code works once. A wrong or late one gets 400 `invalid_grant`.

An app can end its own connection: `POST <origin>/oauth/revoke` as `application/x-www-form-urlencoded` with `token` (RFC 7009). The answer is 200, also for a token that is unknown or was replaced, and then nothing ends.

The token does not expire. The app is listed in Settings under Connected apps. When the person disconnects it there, its token is refused and its sockets close at once: sign in again.

An app that registers itself always gets one group, whatever its name. A connection for one group or for all groups is for agents. It is refused here with 403 `agents_use_mcp`. 401 always means that the token has ended or is unknown, also on the sockets and at `/mcp`. A token that belongs elsewhere gets 403.

An app cannot make further connections: `POST /api/connections` is refused with 403 `sign_in_with_browser`.

### Mycelium

The client `mycelium` signs in the same way, with these differences:

- The only `redirect_uri` is `<MYCELIUM_URL>/api/v1/artefacts/callback`, where `MYCELIUM_URL` is the [setting](deploy.md) of the Artefacts server. Without that setting the client is refused.
- `network` and `public_key` are needed too: the network ID, and the `x` of its Ed25519 key. See [signed-calls.md](signed-calls.md).
- The answer to `POST /oauth/token` also has `network_token`, the token of a connection for all groups. It is for `/mcp`, `PUT /api/connected-app/groups` and `/api/live/instructions`. `access_token` acts as the person.

Both are one entry in Connected apps. Disconnecting it, or revoking either token, ends both and deletes the matched groups. Signing in again with the same `network` replaces both tokens and the key, and keeps the matched groups. The old tokens end at once.

If the person had connected that network by hand, the sign-in takes that entry over, with its name and its matched groups. Of several, it takes the one used last. Another person who signs in with the same `network` gets an entry of their own, and the first one stays as it is.

A chat in No Group that comes from Mycelium keeps the access it was given. The first call signed for it by another connected app of the same person moves that access to this app, if it uses the same `chat` ID. Mycelium then no longer has it.

### Mycelium Runtime

The client `runtime` gets the same two tokens as `mycelium`, with these differences:

- `redirect_uri` is a loopback address, as for `workspaces`. `MYCELIUM_URL` is not needed.
- A person matches its groups in Settings. They are never matched on their own.

Runtime finds all of this in what the server declares as `mycelium/person`:

- `/.well-known/oauth-protected-resource` names the web API described here, `mycelium.artefacts`, and the client. It also says that ending the connection deletes the matched groups, and where a person removes it.
- The capabilities of `/mcp` give the addresses: `api` is `/api`, `live` is `/api/live`, and `match_groups` is `/settings`.

## Errors

Every error is JSON: `{"code": "...", "message": "...", "errors": [{"field": "...", "message": "..."}]}`. `errors` is there only for wrong fields. `message` can be shown to the person.

| Status | Code                 | Meaning                                              |
| ------ | -------------------- | ---------------------------------------------------- |
| 401    | `connection_refused` | The token is wrong or the connection was removed     |
| 401    | `sign_in_required`   | No token was sent                                    |
| 404    | `not_found`          | It does not exist, or the person has no access       |
| 409    | `changed_since`      | Someone saved a newer version than the one in `base` |

## Artefacts

| Request                                                        | Answer                                           |
| -------------------------------------------------------------- | ------------------------------------------------ |
| `GET /api/artefacts`                                           | Every artefact of the person                     |
| `GET /api/artefacts/:id`                                       | One artefact                                     |
| `GET /api/artefacts/:id/versions`                              | Its versions                                     |
| `GET /api/artefacts/:id/versions/:n/content`                   | The content of version `n`, as it was saved      |
| `GET /api/artefacts/:id/versions/:n/file`                      | The same as a download, with a file name         |
| `GET /api/artefacts/:id/versions/:n/thumbnail`                 | A PNG, if the artefact has `hasThumbnail`        |
| `GET /api/artefacts/:id/versions/:n/artboards/:artboard/image` | A PNG of one artboard of a design, by ID or name |
| `POST /api/artefacts/:id/versions?base=:n&note=`               | Saves the body as a new version on top of `n`    |
| `POST /api/artefacts/:id/versions/:n/restore`                  | Saves version `n` again as the newest            |

Version numbers can have gaps, also for pages: a person can choose which older versions are kept, and the others are deleted. A deleted version answers 404. Take the version before another from the list, not from its number.

An artefact:

```json
{
  "id": "0c1f4c1e-6f0a-4a53-9d5e-0a4f7f3b2c11",
  "kind": "design",
  "title": "Webhook retry screens",
  "latestVersion": 3,
  "mediaType": "application/json",
  "size": 18230,
  "collectionId": null,
  "followsCollection": true,
  "groupIds": ["5a0f1b9e-3c55-4d6e-8a43-b7f5ce0c7a20"],
  "designSystemId": null,
  "address": null,
  "isPublic": false,
  "isStarred": false,
  "hasThumbnail": true,
  "chatId": "chat-1",
  "createdByKind": "agent",
  "createdByName": "Release captain",
  "editedByKind": "person",
  "editedByName": "Sam",
  "createdAt": "2026-12-28T11:05:00.000Z",
  "updatedAt": "2026-12-28T11:52:00.000Z"
}
```

- `kind` is one of `design`, `page`, `markdown`, `drawing`, `typst`, `doc`, `slides`, `dashboard`, `motion`, `design_system` and `file`.
- `createdByKind` and `editedByKind` are `person` or `agent`.
- A version has `version`, `mediaType`, `size`, `note`, `authorKind`, `authorName` and `createdAt`.
- Every `GET` of a version also takes `latest` as `:n`, and answers 302 to the newest version.
- A picture of an artboard is drawn when it is first asked for. The answer is 503 `no_browser` when the server has no browser.
- Content has an `ETag`. A saved version never changes, so the app can keep it.
- To save, send the bytes with `Content-Type: application/octet-stream`. The answer is `{"outcome": "saved", "artefact": {...}}`.

## Making, changing and deleting artefacts

| Request                                                            | Answer                                |
| ------------------------------------------------------------------ | ------------------------------------- |
| `POST /api/artefacts`                                              | 201 and the new artefact              |
| `POST /api/artefacts/upload?title=&collectionId=&kind=&mediaType=` | 201 and the new artefact, from a file |
| `PATCH /api/artefacts/:id`                                         | The changed artefact                  |
| `DELETE /api/artefacts/:id`                                        | 204                                   |

- **New:** `{"title": "...", "kind": "design", "collectionId": null, "content": "..."}`. `title` and `kind` are required, and `kind` can be any kind except `file`. Without `content` it starts empty.
- **From a file:** send the bytes with `Content-Type: application/octet-stream`, up to 40 MB. Only `title` is required. `kind` is `file` unless given, and `mediaType` is the file's own type, such as `application/pdf`.
- **Change:** any of `title`, `collectionId` and `designSystemId`. `null` takes the artefact out of its collection.

## Collections

| Request                       | Answer                                                            |
| ----------------------------- | ----------------------------------------------------------------- |
| `POST /api/collections`       | 201 and the new collection                                        |
| `GET /api/collections`        | Every collection, in order                                        |
| `PATCH /api/collections/:id`  | The changed collection                                            |
| `DELETE /api/collections/:id` | 204. Every page and artefact in the collection is deleted with it |

The body has `name`, `description`, `icon` and `colour`. Only `name` is required for a new one. A change can also have `position`, the place in the list from 0. A collection with a `builtin` other than `null` can only change its `position`: anything else, and deleting it, gets 409 `collection_builtin`.

## Pages

| Request                                   | Answer                                                 |
| ----------------------------------------- | ------------------------------------------------------ |
| `POST /api/pages`                         | 201 and the new page                                   |
| `GET /api/pages`                          | Every page, without its text                           |
| `GET /api/pages/:id`                      | One page, with its text in `body` as Markdown          |
| `PATCH /api/pages/:id`                    | The changed page, without its text                     |
| `DELETE /api/pages/:id`                   | 204. Every page inside it is deleted with it           |
| `GET /api/pages/:id/versions`             | Its versions                                           |
| `GET /api/pages/:id/versions/:n`          | `{"title": "...", "body": "..."}`                      |
| `POST /api/pages/:id/versions/:n/restore` | The page, after saving version `n` again as the newest |

- **New:** `{"collectionId": "...", "parentId": null, "title": "...", "body": "..."}`. Only `collectionId` is required.
- **Change:** `title`, or `place` to move the page: `{"collectionId": "...", "parentId": null, "position": 0}`. The text is edited in the web view.
- `collectionId` and `parentId` say where a page is, and `position` orders the pages with the same parent.
- A page version has `version`, `title`, `authorKind`, `authorName`, `createdAt` and `updatedAt`.
- A page with `isReadOnly` is kept in Mycelium: a change gets 409 `page_read_only`. A page with `isInstructions` cannot be moved or deleted.

## Sharing

`:kind` is `artefact`, `page` or `collection`.

| Request                                           | Answer                                                    |
| ------------------------------------------------- | --------------------------------------------------------- |
| `GET /api/groups`                                 | The groups, in order: `id`, `name`, `icon`, `colour`      |
| `GET /api/access/:kind/:id`                       | Who can open it                                           |
| `PUT /api/access/:kind/:id/:readerKind/:readerId` | The same, after `{"level": "view"}` for one group or chat |
| `DELETE /api/access/:kind/:id`                    | The same, after it follows its collection again           |
| `GET /api/addresses/:kind/:id`                    | Its public address                                        |
| `PUT /api/addresses/:kind/:id`                    | The same, after a change                                  |
| `GET /api/access-requests`                        | The open requests for access                              |
| `POST /api/access-requests/:id/decision`          | 204                                                       |

Access is `{"followsCollection": true, "collectionId": "...", "readers": [{"reader": {"kind": "group", "id": "..."}, "name": "Work", "level": "edit"}]}`.

- `level` is `none`, `view`, `suggest` or `edit`. `readerKind` is `group` or `chat`.
- While `followsCollection` is true, `readers` are those of the collection. Setting a level gives the item its own access, which starts as a copy of the collection's.
- `DELETE` for something that is in no collection gets 409 `no_collection`.

An address is `{"name": "tides", "url": "https://tides.pages.example.com", "isPublic": false, "isSaved": false, "inside": [], "privateArtefacts": []}`.

- To make something public or private, send `{"isPublic": true}` or `{"isPublic": false}`. To choose the address, send `name`. Both can go together. An address someone else has gets 409 `address_taken`.
- While `isSaved` is false, `name` is a suggestion.
- A public page or collection shows every page inside it, also those added later. `inside` holds their titles. `privateArtefacts` holds the `id` and `title` of embedded artefacts that a visitor sees only as a name.

A decision is `{"decision": "allow", "level": "view"}` or `{"decision": "decline"}`. A request that was already answered gets 409 `already_decided`.

## Stars and comments

| Request                                    | Answer                                             |
| ------------------------------------------ | -------------------------------------------------- |
| `PUT /api/stars/:kind/:id`                 | 204                                                |
| `DELETE /api/stars/:kind/:id`              | 204                                                |
| `POST /api/comments/:kind/:id`             | 201 and the new comment                            |
| `GET /api/comments/:kind/:id`              | Its comments                                       |
| `PATCH /api/comments/:kind/:id/:commentId` | The comment, after `{"resolved": true}` or `false` |

- Stars take `artefact`, `page` and `collection`. Comments take `artefact` and `page`.
- A new comment is `{"body": "...", "parentId": null}`. `parentId` is the comment it replies to.
- A comment has `id`, `parentId`, `body`, `anchor`, `resolved`, `authorKind`, `authorName` and `createdAt`. `anchor` is the place on a design that the web app uses for its pins, or `null`.

## Artefacts of a chat and of a group

Take them from `GET /api/artefacts`. There is no separate request for either.

- **A chat:** `chatId` is the `chat` of the signed call that created the artefact. It is `null` when a person or a connection for one group created it.
- **A group:** `groupIds` holds the groups that can open the artefact. These are IDs of the Artefacts service. To find the ID for a group of the network, read `GET /api/connections`, take the connection whose `network` is the network's ID, and look in its `groups`:

  ```json
  { "externalId": "g-work", "externalName": "Work", "groupId": "5a0f1b9e-3c55-4d6e-8a43-b7f5ce0c7a20" }
  ```

  `groupId` is `null` until the person has matched the group.

## Following changes

Open a WebSocket to `/api/live` with the same `Authorization` header. Each message is one JSON object that says what changed, without the new content:

| Message                                              | Read again                               |
| ---------------------------------------------------- | ---------------------------------------- |
| `{"type": "artefact", "id": "...", "version": 4}`    | That artefact                            |
| `{"type": "artefact", "id": "...", "deleted": true}` | Nothing: remove it                       |
| `{"type": "access"}`                                 | The list, because `groupIds` can change  |
| `{"type": "connections"}`                            | The connections and their matched groups |
| `{"type": "groups"}`                                 | The groups                               |

`version` can be missing. Other types are `page`, `collection`, `comments`, `suggestions`, `data`, `requests`, `stars` and `settings`. Ignore a type the app does not know.

Messages sent while the app was not connected are not repeated. After each connect, read the list again. The server closes the socket with code 4401 as soon as the connection is removed.

## Showing an artefact or a page in a web view

- `/content/artefacts/:id` is the artefact's screen without the sidebar and the header.
- `/content/pages/:id` is the same for a page: its title, its editor and, from 837 pixels wide, "On this page".

A link to another page or artefact opens in the same view, and the address changes with it. The web view signs the person in itself, with the ordinary sign-in of the service. It does not use the token.

## Importing from Mycelium

Mycelium starts the import. Artefacts has no page for it.

`POST /api/import/mycelium` with `{"token": "<export token>"}` imports everything from the Mycelium at `MYCELIUM_URL`. The token is the one [mycelium-export.md](mycelium-export.md) describes. The answer is 202 with the status, 409 `import_running` while an import runs, or 409 `import_not_set_up` without `MYCELIUM_URL`.

`GET /api/import` answers with the status:

```json
{
  "state": "importing",
  "kinds": {
    "artefacts": {
      "total": 40,
      "done": 18,
      "problems": [{ "title": "Old sketch", "reason": "The file is damaged" }]
    },
    "pages": { "total": 8, "done": 8, "problems": [] },
    "instructions": { "total": 4, "done": 4, "problems": [] },
    "publicLinks": { "total": 3, "done": 1, "problems": [] }
  },
  "olderVersionsLeft": 2430,
  "error": null
}
```

- `olderVersionsLeft` counts the versions that stay in Mycelium only, because an import brings the newest 20 of each artefact. It is 0 until Mycelium has been read.
- `kinds` is `null` until Mycelium has been read. `done` counts everything that was handled, problems included. `pages` leaves out the instructions.
- The import has finished when `state` is `done`. It has failed when `state` is `signed_out` and `error` says why. Artefacts then makes Mycelium's copies editable again.
- No message on the socket at `/api/live` tells about the status. Ask for it again while `state` is `importing`.
- `DELETE /api/import` stops it. The answer is 204 once it has stopped and Mycelium's copies are editable again, or 503 `mycelium_read_only` when Mycelium could not be reached for that. What was saved stays, and a later import carries on. After `done` it only forgets the status, and Mycelium stays read-only.
- The status is kept in memory. When Artefacts restarts during an import, `state` is `signed_out`, `error` is `null`, and Mycelium is still read-only.

## Public pages that Mycelium passes on

While the domain of the public pages leads to Mycelium, Mycelium sends each request for it to the origin of Artefacts, with the same method, path, query, headers and body, and two headers more:

| Header                   | Value                                                        |
| ------------------------ | ------------------------------------------------------------ |
| `X-Artefacts-Host`       | The host that the visitor opened, at or under `PAGES_DOMAIN` |
| `X-Artefacts-Connection` | The `network_token` from [signing in](#mycelium)             |

Artefacts then answers as if the request had come to that host. With another host or token it answers 403. Mycelium passes the answer on as it is, redirects and cookies included, without waiting for the end: `/_site/changes` stays open. Public pages use no WebSockets, so an upgrade gets 404.
