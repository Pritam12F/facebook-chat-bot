# messenger-bot

A Facebook Messenger bot built on [`biar-fca`](https://www.npmjs.com/package/biar-fca) (an
unofficial Messenger client that logs in as a real user account and communicates over MQTT —
the same realtime protocol the Messenger web app uses).

It does two things:

1. **Runs slash commands** (`/ping`, `/help`, `/chatstart`, …)
2. **Guards group nicknames** — automatically reverts nickname changes made by users who aren't
   authorized.

Plain CommonJS JavaScript, run directly with Node — no build step.

---

## Quick start

```bash
pnpm install
pnpm start          # runs: node src/index.js
```

### Authentication

The bot logs in with a saved Facebook session (`src/appstate.json`). If that file is missing, it
falls back to credentials from a `.env` file:

```
FACEBOOK_EMAIL=you@example.com
FACEBOOK_PASSWORD=yourpassword
```

After a successful credential login it writes `src/appstate.json` automatically, so subsequent
runs reuse the session.

> **Getting `appstate.json` manually:** install the "Cookie Editor" browser extension, log in to
> facebook.com, export your cookies as JSON, and save them as `src/appstate.json`.

---

## How it works

### Startup

`main()` in [`src/index.js`](src/index.js):

1. Loads `.env` and records `startTime` (used by `/uptime`).
2. Loads state into memory:
   - `allowed-chats.json` → a `Set` of thread IDs the bot is active in.
   - `owners.json` → the permission object (see [Permissions](#permissions)).
3. Logs in via `fca.login(...)`, yielding the `api` handle.
4. Saves the session to `appstate.json` if it wasn't already present.
5. **Auto-discovers commands** — scans `src/modules/commands/*.js` and registers any module
   exporting `{ name, execute }`.
6. **Auto-discovers listeners** — scans `src/modules/events/*.js` and registers any module
   exporting `{ name, onEvent }`.
7. Starts the event loop with `api.listenMqtt(...)`.

Adding a command or listener is just dropping a file in the right folder — no wiring required.

### The event loop

Every incoming event (message, typing indicator, nickname change, …) runs through the
`listenMqtt` callback, which computes:

```js
const isWhitelisted = whitelist.has(event.threadID);   // is this chat enabled?
const senderID      = (event.senderID || event.author || "").toString();
const isSuperAdmin  = senderID === botID || owners.superAdmins.has(senderID);
```

Then:

- **Listeners** run only in whitelisted chats:
  `for (const listener of listeners) listener.onEvent({ api, event, owners })`
- **Commands** run for messages starting with `/`. The chat gate is:

  ```js
  // In a non-whitelisted chat, the ONLY thing allowed is a super admin's /chatstart.
  if (!isWhitelisted && !(commandName === "chatstart" && isSuperAdmin)) return;
  ```

  In a whitelisted chat, every command runs (subject to its own permission check). Each command
  receives a context bag:

  ```js
  { api, event, args, commands, startTime, whitelist, saveWhitelist, owners, saveOwners }
  ```

---

## Architecture

```
src/
├── index.js                      # entry point: login, loaders, event loop
├── appstate.json                 # Facebook session (cookies)
├── allowed-chats.json            # thread IDs the bot operates in
├── owners.json                   # all permissions
└── modules/
    ├── commands/                 # slash commands — export { name, execute }
    │   ├── chatstart.js  chatstop.js
    │   ├── nickallow.js  nickdeny.js  nickban.js  nickunban.js
    │   ├── help.js  ping.js  say.js  time.js  uptime.js
    └── events/                   # event listeners — export { name, onEvent }
        └── nickname-guard.js
```

- **Commands** react to `/slash` messages.
- **Listeners** react to *any* event.

Both are auto-loaded at startup.

---

## Permissions

All permissions live in [`src/owners.json`](src/owners.json):

```json
{
  "superAdmins": ["61589481230036", "61557971346134"],
  "nicknameAdmins": {},
  "nicknameBanned": {}
}
```

- `superAdmins` — **global** list of user IDs. Can do anything, anywhere. The bot's own account
  is always treated as a super admin.
- `nicknameAdmins` — **per-chat** map (`{ threadID: [userID, ...] }`). Full freedom over nickname
  changes in that chat.
- `nicknameBanned` — **per-chat** map. Cannot change *any* nickname in that chat, not even their
  own.

`loadOwners()` reads this into an object with helper methods (`isNicknameAdmin`,
`isNicknameBanned`, `addNicknameAdmin`, `removeNicknameAdmin`, `banNickname`, `unbanNickname`);
`saveOwners()` writes it back. Commands mutate the object, then call `saveOwners()` to persist.

### Tiers — who can change nicknames

| Tier                       | Scope    | Can change nicknames               |
| -------------------------- | -------- | ---------------------------------- |
| **superAdmins** (+ bot)    | Global   | Anyone's, in any chat              |
| **nicknameAdmins**         | Per-chat | Anyone's, in that chat             |
| normal user                | —        | Only their own                     |
| **nicknameBanned**         | Per-chat | None — even their own is reverted  |

Separately, **chat gating** (`allowed-chats.json`) controls *where* the bot runs at all. By
default the bot operates in **no** chats; a super admin enables one with `/chatstart`.

---

## Commands

| Command              | Permission              | Description                                                                 |
| -------------------- | ----------------------- | --------------------------------------------------------------------------- |
| `/ping`              | anyone                  | Replies "Pong!"                                                             |
| `/help`              | anyone                  | Lists loaded commands and their descriptions                                |
| `/say <text>`        | anyone                  | Echoes the text back                                                        |
| `/time`              | anyone                  | Current date and time                                                       |
| `/uptime`            | anyone                  | How long the bot has been running                                           |
| `/chatstart`         | super admin             | Enable the bot in the current chat (the only command usable in a new chat)  |
| `/chatstop`          | super admin             | Disable the bot in the current chat                                         |
| `/nickallow @user`   | super admin             | Grant nickname freedom to user(s) **in this chat**                          |
| `/nickdeny @user`    | super admin             | Revoke that grant in this chat                                              |
| `/nickban @user [\| NewName]` | super admin    | Ban user(s) from any nickname change in this chat (also clears their grant); optionally set a nickname at the same time |
| `/nickunban @user`   | super admin             | Lift the ban in this chat                                                   |

> "anyone" still requires the chat to be whitelisted.

### Targeting users

Facebook does **not** attach mention metadata to command messages, so the `/nick*` commands
resolve targets from the message text, in priority order:

1. **Reply** — reply to the person's message, then run the command (most reliable).
2. **User ID** — paste a numeric ID, e.g. `/nickallow 100012345`.
3. **@name / name** — matched against the chat's member list (real names and current nicknames),
   e.g. `/nickallow @John Doe`. Multiple targets at once are supported, e.g.
   `/nickban @John @Jane`.

#### Banning with a new nickname

`/nickban` can ban **and** set a nickname in one message. Use `|` to separate the target from the
new name (or use a reply, where the whole message is the new name):

```
/nickban @John Doe | Muted
/nickban 100012345 | Muted
(reply to John) /nickban Muted
```

---

## The nickname guard

[`src/modules/events/nickname-guard.js`](src/modules/events/nickname-guard.js) runs only in
whitelisted chats. It keeps in memory:

- `knownNicknames` — `threadID → Map(userID → correct nickname)`
- `memberNames` — `threadID → Map(userID → first name)` (fallback)
- `loadedThreads` / `loadingThreads` — which threads have been snapshotted

**Snapshotting:** the first time the guard sees any event in a thread, it calls
`api.getThreadInfo()` once to record everyone's current nicknames — capturing the "good" state
*before* anyone tampers.

**On a nickname change** (`logMessageType === "log:user-nickname"`):

1. Identify who was changed, the new value, and who did it.
2. Decide:
   - **Allowed** if the changer is the bot, a super admin, a nickname admin for this chat, **or**
     it's a non-banned user editing their own nickname → accept and update the baseline.
   - **Otherwise revert.** The revert target is the member's prior nickname (if there was a clean
     pre-change snapshot); if the member had no nickname, it's **cleared** (set to empty).

The bot's own revert produces another nickname event, which the guard treats as authorized — so
there's no infinite loop.

---

## Extending the bot

**Add a command** — create `src/modules/commands/mycmd.js`:

```js
"use strict";
module.exports = {
  name: "mycmd",
  description: "What it does — shown by /help",
  async execute({ api, event, args, owners, saveOwners }) {
    api.sendMessageMqtt("Hello!", event.threadID, event.messageID);
  },
};
```

**Add a listener** — create `src/modules/events/mylistener.js`:

```js
"use strict";
module.exports = {
  name: "my-listener",
  description: "What it watches for",
  async onEvent({ api, event, owners }) {
    // inspect event.type / event.logMessageType and react
  },
};
```

Restart the bot to load new files.

---

## Data files reference

| File                     | Role                          | Shape                                                                |
| ------------------------ | ----------------------------- | ------------------------------------------------------------------- |
| `src/appstate.json`      | Facebook session cookies      | array (produced by biar-fca)                                        |
| `.env`                   | Credential fallback           | `FACEBOOK_EMAIL`, `FACEBOOK_PASSWORD`                              |
| `src/allowed-chats.json` | Chats the bot operates in     | `["threadID", ...]`                                                 |
| `src/owners.json`        | All permissions               | `{ superAdmins: [...], nicknameAdmins: {thread:[...]}, nicknameBanned: {thread:[...]} }` |
