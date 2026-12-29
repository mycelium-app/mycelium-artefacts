# What the import needs from Mycelium

How Artefacts reads a person's artefacts, knowledge pages and agent instructions out of Mycelium, and how Mycelium's copies become read-only. Mycelium implements everything on this page. `apps/server/src/testing/test-mycelium.ts` answers the same requests with invented data, and `apps/server/src/imports/imports.schemas.ts` checks the answers.

All addresses are under `<Mycelium>/api/v1`. JSON fields are in snake case and times are RFC 3339 in UTC.

## Permission

Mycelium can start the import itself and hand over a token with the scope below, see [app-api.md](app-api.md#importing-from-mycelium). An import that a person starts in Artefacts uses Mycelium's device sign-in with the kind `export`.

1. Artefacts sends `POST /device` with `{"kind": "export", "label": "Artefacts", "hostname": "<host of Artefacts>", "os": "", "arch": ""}`. The answer is the usual one: `device_code`, `verification_uri_complete`, `interval` and the rest.
2. The person opens `verification_uri_complete` and approves. The page says that the app at that host can read all artefacts, knowledge pages and instructions, and can make them read-only in Mycelium. It names nothing else.
3. Artefacts sends `POST /device/token` every `interval` seconds, with the usual `authorization_pending`, `access_denied` and `expired_token` answers. The answer holds `token`.

The token has one scope, `artefacts:export`. It opens the three addresses below and nothing else, it belongs to the person who approved it, and it expires after 24 hours. Artefacts keeps it in memory only.

## Everything in one answer

`GET /export` answers with what the person owns:

```json
{
  "groups": [{ "id": "3f…", "name": "Work" }],
  "chats": [{ "id": "8a…", "title": "Plan the trip" }],
  "collections": [
    {
      "id": "51…",
      "name": "harbour",
      "builtin": null,
      "position": 0,
      "access": [{ "group_id": "3f…", "level": "edit" }]
    }
  ],
  "pages": [
    {
      "id": "c2…",
      "collection_id": "51…",
      "parent_id": null,
      "title": "Releasing",
      "body": "Push one tag.",
      "position": 0,
      "layer": null,
      "access": null,
      "author": { "kind": "person", "name": "Sam" },
      "edited_at": "2026-11-04T09:00:00Z",
      "created_at": "2026-11-02T09:00:00Z",
      "versions": []
    }
  ],
  "artefacts": [
    {
      "id": "d7…",
      "kind": "design",
      "title": "Webhook retry screens",
      "address": "webhook-screens",
      "public": true,
      "design_system_id": null,
      "chat_id": "8a…",
      "access": [{ "chat_id": "8a…", "level": "edit" }],
      "created_at": "2026-11-02T09:00:00Z",
      "updated_at": "2026-11-03T09:00:00Z",
      "versions": [
        {
          "version": 1,
          "media_type": "application/vnd.mycelium.design+json",
          "sha256": "<64 hexadecimal digits>",
          "note": null,
          "author": { "kind": "agent", "name": "Plan the trip" },
          "created_at": "2026-11-02T09:00:00Z"
        }
      ],
      "comments": [
        {
          "id": "e9…",
          "body": "Larger, please.",
          "anchor": { "artboard": "a1" },
          "resolved": false,
          "author": { "kind": "person", "name": "Sam" },
          "created_at": "2026-11-03T10:00:00Z"
        }
      ],
      "data": [{ "key": "votes", "value": { "a": 2 }, "updated_at": "2026-11-05T09:00:00Z" }]
    }
  ]
}
```

- **Groups:** every group of the person.
- **Chats:** only conversations without a group that have access to an artefact.
- **Access:** each entry has either `group_id` or `chat_id`, and a level: `view`, `suggest` or `edit`. A collection that is open to every group lists each group. An artefact's access given to a project or a grouped conversation is listed as its group's. Where one reader would appear twice, send the highest level once.
- **Page access:** `null` means that the page follows its collection. A list replaces the collection's access for that page and the pages inside it.
- **Knowledge pages:** a group that can write a collection today gets `edit`. A role of a team agent gets its own access with `suggest`, because an agent's change to it needs approval today.
- **Swarm collection:** `builtin` is `"swarm"`.
- **Instructions:** one collection with the ID `instructions` and `builtin` `"instructions"`, and one page for each layer with the ID `instructions:<layer>`. `layer` is `all_groups`, `group:<group ID>` or `assistant:<assistant ID>`. Each group gets `suggest` on what it can read. `versions` holds the earlier texts, oldest first, without the current one.
- **Author names:** a person's name, or the title of the conversation for an agent. Where Mycelium does not know the conversation, send `Agent`.
- **Artefact versions:** oldest first, all of them. `address` is the slug, also for a private artefact.

Memories, access requests that wait and changes that wait for approval are left out. Decide what waits before the import.

## Contents

`GET /export/files/<sha256>` answers with the stored bytes of a version, or of an artboard that a stored design names in `html_sha256`. The answer is 404 when Mycelium has no such content, or it belongs to someone else. Artefacts reads up to six at a time and checks each hash.

## Read-only

`PUT /export/read-only` with `{"read_only": true}` answers 204. From then on Mycelium refuses every change by a person, an agent or a public page to that person's artefacts, their comments, page data and access, knowledge collections and pages, and instructions. It answers 409 `moved_to_artefacts`, "This has moved to Artefacts. Change it there." Reading, public links and everything else in Mycelium keep working. `{"read_only": false}` lifts it.

- The switch holds across restarts.
- It is on before the 204 is sent: a change that was accepted earlier is in the next `GET /export`.
- A person can lift it in Mycelium's settings too, in case Artefacts cannot.

## What happens in an import

1. When a person starts it in Artefacts, Artefacts first reads everything and downloads the contents, while Mycelium works as usual. The person sees the counts and what cannot be imported, and presses Import.
2. Artefacts turns read-only on, reads everything, downloads what it does not have and saves it.
3. If it fails or is cancelled on the way, Artefacts turns read-only off, and the person can try again.

IDs, versions, authors, dates, comments, page data and addresses are kept. Groups are matched by name, and missing ones are created. Previews are drawn again. Instructions and the Swarm collection stay read-only here until Mycelium or Runtime follows them, see [instructions.md](instructions.md). Importing again adds what is new and brings changes over. It never replaces something that was changed or deleted here: it lists it instead.

A chat keeps its access when its app later signs calls with the same chat ID that Mycelium used, see [signed-calls.md](signed-calls.md). Importing again later leaves that access as it is. If Runtime gives imported chats new IDs, that access stays unused.
