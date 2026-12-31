# Instructions for agents

How an app that runs agents, such as Mycelium Runtime, gets the instructions that people keep in Artefacts, and keeps working while Artefacts cannot be reached.

## What Artefacts keeps

The collection Instructions has one page for all groups and one for each group. The app sees a page only if its group is matched to a group in Artefacts. Pages that a person adds beside or inside them are ordinary pages, and chats do not get them. Mycelium also has a page for each of its assistants.

A person changes instructions like any page. An agent needs access to the page, as for every page: with "can suggest" its change waits until a person accepts it. A change from a Mycelium chat also waits when nobody has decided about its access: the chat or its group has no level on the page. "Can view" and "no access" refuse the change. The pages have a history. They cannot be moved or deleted. An empty page means no instructions.

## Roles in the Swarm collection

A page that is added or moved below another page of the Swarm collection gets its own access. It starts as a copy of the access it would have followed, with "can edit" lowered to "can suggest", so a person accepts every change an agent makes to a role. A person can change that access afterwards.

## Finding the addresses

The MCP server at `/mcp` declares both addresses in its capabilities, in the answers to `initialize` and `server/discover`. An app uses them only when they are declared:

```json
{
  "extensions": {
    "mycelium/instructions": {
      "addresses": { "groups": "/api/connected-app/groups", "live": "/api/live/instructions" }
    }
  }
}
```

A path belongs to the origin of the MCP address. `groups` takes the groups of the app, see [signed-calls.md](signed-calls.md), and `live` is the socket below. Every connection gets the declaration, but both addresses need the token of a connection for all groups.

Before a sign-in, `/.well-known/oauth-protected-resource` names `mycelium/instructions` in `mycelium/extensions`, so an app can offer to connect all its groups.

## Following them

The app opens a WebSocket to `/api/live/instructions` on the origin of Artefacts, with `Authorization: Bearer <token>`. The token is the one of its connection for all groups, see [signed-calls.md](signed-calls.md). A token for one group or for a person gets 403, and an unknown one 401.

Artefacts sends everything when the socket opens, and everything again after each change:

```json
{
  "instructions": [
    {
      "id": "3f0c5a52-7b0e-4d58-9c0f-6a3b1d7e2f10",
      "groups": null,
      "title": "All groups",
      "text": "Be brief.",
      "version": 4,
      "editedAt": "2027-01-04T11:40:00.000Z"
    },
    {
      "id": "b1a7e0c4-52d9-4f0b-8a55-0c9f3e6d7a21",
      "groups": ["g-work"],
      "title": "Work",
      "text": "Use the tide table.",
      "version": 1,
      "editedAt": "2027-01-04T11:20:00.000Z"
    }
  ],
  "decisions": [
    {
      "suggestionId": "0f6d2c7b-93a1-4a6e-b0d8-5e2c9a7f1b34",
      "chat": "chat-1",
      "outcome": "declined",
      "reason": null,
      "decidedAt": "2027-01-04T11:55:00.000Z"
    }
  ]
}
```

- `id` is the page.
- `groups` holds the app's own IDs for the groups. `null` means every chat, also in No Group.
- A connection of the client `mycelium` also gets the pages of assistants. They have `"groups": []` and `assistant`, the assistant's ID in Mycelium. No other app gets them.
- `text` is Markdown.
- `decisions` holds what a person decided in the last 7 days about suggestions that chats of this app made, for instructions and everything else, oldest first. `chat` is the chat ID from the signed call, `outcome` is `accepted` or `declined`, and `reason` is `null`. The same decision is in several messages, so the app remembers which ones it has told a chat about.
- A message replaces the previous one completely. A group that is left out has no instructions of its own.
- A change that a person types arrives about a second later.

The app keeps the last message on disk and gives a new chat the text for all groups, then the text for its group. It uses the copy while the socket is closed, and never asks Artefacts when a chat starts. It answers pings, and opens the socket again when it closes, waiting longer after each failure. Close code 4401 means that a person disconnected the app: keep the copy, and ask the person to connect again.

## Before the first connection

Imported instructions and the Swarm collection are read-only in Artefacts until an app opens this socket for the first time, because Mycelium still uses its own copies. From then on they are changed in Artefacts only.
