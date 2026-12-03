# Fizz sync (v2): one account, every device

Fizz on the web and the Fizz Android app keep the same chats, projects and settings for a RanEddie ID. The server
(`/api/data`, Upstash Redis) is the source of truth; each device keeps a local copy to work offline and catches up.

## What is stored, per RanEddie ID user

| Item id | What | Notes |
|---|---|---|
| `c-<chatId>` | One Fizz chat (title, messages, updated) | one item per conversation |
| `p-<projectId>` | One Fizz DEV project (name, files, chats/tasks, GitHub `remote`, settings) | text files only; binaries stay on the device |
| `settings` | The user's Fizz settings that aren't secret (theme, model, mode, skills…) | keys and tokens are never synced here |

Connections (GitHub, Vercel, Notion…) are stored separately, sealed with `FIZZ_SECRET`, and never sent to a device
(see "Connections"). RanEddie ID metadata keeps only the tiny settings it already held (`privateMetadata.fizz`).

Limits: an item up to 5 MB of text, 40 MB per user. Over a limit the server answers 413 / 507 and the device says so
("This project is too big to sync — 6.2 MB of 5 MB"); nothing is dropped silently, the local copy stays.

## Redis layout

```
fizz:u:<uid>:seq           INCR counter — the user's version clock
fizz:u:<uid>:idx           HASH id → {"kind","name","v","updated","size","chunks","deleted"}
fizz:u:<uid>:i:<id>:<n>    item data in chunks of 700 KB (Upstash requests are about 1 MB at most)
fizz:u:<uid>:lock:<id>     SET NX PX 10000 while an item is written
```

## Protocol (`/api/data`, RanEddie ID session token in `Authorization: Bearer …`)

- `GET /api/data?since=<v>` → `{ v, items: [meta…] }`: everything changed after version `v` (tombstones included).
  Cheap: devices call it every 5 s while visible, and on open / resume. `v` is the cursor for the next call.
- `GET /api/data?id=<id>` → `{ id, v, data }`.
- `PUT /api/data` `{ id, kind, name, base, data, baseFiles? }` → `{ ok, v, merged?, data?, conflicts? }`.
  `base` is the version the device last had (0 for new). If the server still has `base`, the item is written as is.
  Otherwise the server merges (below), writes the result, and returns it so the device adopts it.
- `DELETE /api/data?id=<id>` → a tombstone (`deleted: true` with a new version) so other devices delete it too.

## Merging (netlify/lib/sync-core.mjs — the same code on the server, the web and in the app's tests)

- **Chats**: the union of messages by id, in time order; for the same message the finished / longer copy wins; the
  title of the newer copy.
- **Projects**: per file, three-way with the device's base (`baseFiles`: path → hash of what the device last synced):
  only one side changed → that side; both changed the same file differently → the device's version, and the other is
  kept as `name (other device).ext` (reported in `conflicts`). A file deleted on one side and unchanged on the other is
  deleted. Project chats merge like chats. Other fields: the device's, except a GitHub `remote` is never lost.
- **Settings**: per field, the newer write.

Nothing is overwritten silently: a real conflict always leaves both versions.

## Connections

`fizz:u:<uid>:conn` (a hash: cookie name → sealed value) holds each connection sealed with AES-256-GCM (`FIZZ_SECRET`),
exactly as the cookie held it. `netlify/lib/vault.mjs` runs on every server call (the shared route):
- a signed-in request (RanEddie ID token, or Clerk's `__session` cookie) gets the account's connections added as the
  cookies the functions already read, when this device doesn't have them;
- a connection a function saves or clears is saved to / removed from the account; one a browser already had is copied
  to the account the first time it's seen (the move from cookies; the cookie keeps working);
- the app opens a "connect" page in a browser tab with `?fizz_session=<token>`; the user is remembered for 15 minutes
  (sealed, HttpOnly) so the provider's return lands in the account.
Tokens never go to a device, into logs, or into RanEddie ID. MCP servers already live per account in Redis.
Google (Gmail, Drive) uses Google's sign-in in each browser: its short-lived token stays on the device.

## Clients

- **Web** (`static-site/assets/sync.js`): uploads what's in the browser once (migration), then pulls changes every
  5 s while the tab is visible and pushes local changes a few seconds after a save.
- **Android**: the same protocol over the RanEddie ID token; a local cache for offline reading.
