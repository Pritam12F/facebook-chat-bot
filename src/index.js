"use strict";

const fca = require("biar-fca");
const fs = require("fs");
const path = require("path");
const dotenv = require("dotenv");

dotenv.config();

const startTime = Date.now();
const appstatePath = path.join(__dirname, "appstate.json");
const allowedChatsPath = path.join(__dirname, "allowed-chats.json");
const ownersPath = path.join(__dirname, "owners.json");

// Thread IDs the bot is actively listening to (managed by /chatstart & /chatstop)
function loadAllowedChats() {
  if (!fs.existsSync(allowedChatsPath)) {
    fs.writeFileSync(allowedChatsPath, JSON.stringify([], null, 2));
    console.log(
      "Created allowed-chats.json — use /chatstart in a chat to enable the bot there.",
    );
  }
  try {
    return new Set(JSON.parse(fs.readFileSync(allowedChatsPath, "utf8")));
  } catch {
    return new Set();
  }
}

function saveAllowedChats(chats) {
  fs.writeFileSync(allowedChatsPath, JSON.stringify([...chats], null, 2));
}

// Hierarchical permissions:
//   superAdmins    — global; can do anything (all commands anywhere, manage
//                    chats and nickname permissions, change any nickname freely)
//   nicknameAdmins — per-chat; full freedom over nickname changes in that chat
//   nicknameBanned — per-chat; cannot change any nickname in that chat, not
//                    even their own
// The per-chat lists are stored as { threadID: [userID, ...] } and held in
// memory as Map(threadID -> Set(userID)).
function threadSet(map, threadID) {
  let s = map.get(threadID);
  if (!s) {
    s = new Set();
    map.set(threadID, s);
  }
  return s;
}

function loadOwners() {
  let data = {};
  try {
    data = JSON.parse(fs.readFileSync(ownersPath, "utf8"));
  } catch {
    data = {};
  }

  const toThreadMap = (obj) => {
    const m = new Map();
    if (obj && typeof obj === "object" && !Array.isArray(obj)) {
      for (const [threadID, ids] of Object.entries(obj)) {
        m.set(threadID, new Set(Array.isArray(ids) ? ids : []));
      }
    }
    return m;
  };

  return {
    superAdmins: new Set(data.superAdmins || []),
    nicknameAdmins: toThreadMap(data.nicknameAdmins),
    nicknameBanned: toThreadMap(data.nicknameBanned),

    isNicknameAdmin(threadID, id) {
      const s = this.nicknameAdmins.get(threadID);
      return !!s && s.has(id);
    },
    isNicknameBanned(threadID, id) {
      const s = this.nicknameBanned.get(threadID);
      return !!s && s.has(id);
    },
    addNicknameAdmin(threadID, id) {
      threadSet(this.nicknameAdmins, threadID).add(id);
    },
    removeNicknameAdmin(threadID, id) {
      const s = this.nicknameAdmins.get(threadID);
      if (s) {
        s.delete(id);
        if (!s.size) this.nicknameAdmins.delete(threadID);
      }
    },
    banNickname(threadID, id) {
      // A ban must override any nickname-admin grant to take effect
      this.removeNicknameAdmin(threadID, id);
      threadSet(this.nicknameBanned, threadID).add(id);
    },
    unbanNickname(threadID, id) {
      const s = this.nicknameBanned.get(threadID);
      if (s) {
        s.delete(id);
        if (!s.size) this.nicknameBanned.delete(threadID);
      }
    },
  };
}

function saveOwners(owners) {
  const fromThreadMap = (m) => {
    const obj = {};
    for (const [threadID, set] of m) obj[threadID] = [...set];
    return obj;
  };
  fs.writeFileSync(
    ownersPath,
    JSON.stringify(
      {
        superAdmins: [...owners.superAdmins],
        nicknameAdmins: fromThreadMap(owners.nicknameAdmins),
        nicknameBanned: fromThreadMap(owners.nicknameBanned),
      },
      null,
      2,
    ),
  );
}

async function getCredentials() {
  if (fs.existsSync(appstatePath)) {
    return { appState: JSON.parse(fs.readFileSync(appstatePath, "utf8")) };
  }

  return {
    email: process.env.FACEBOOK_EMAIL,
    password: process.env.FACEBOOK_PASSWORD,
  };
}

async function main() {
  const credentials = await getCredentials();
  const whitelist = loadAllowedChats();
  const owners = loadOwners();

  console.log("Logging in...");

  fca.login(
    credentials,
    {
      online: true,
      updatePresence: true,
      selfListen: false,
      randomUserAgent: true,
      autoMarkRead: true,
    },
    async (err, api) => {
      if (err) {
        console.error("LOGIN ERROR:", err);
        process.exit(1);
      }

      console.log(`Logged in as: ${api.getCurrentUserID()}`);

      if (!fs.existsSync(appstatePath)) {
        try {
          fs.writeFileSync(
            appstatePath,
            JSON.stringify(api.getAppState(), null, 2),
          );
          console.log(
            "Saved session to appstate.json — future logins will be automatic.",
          );
        } catch (e) {
          console.error("Could not save appstate.json:", e.message);
        }
      }

      const commandsDir = path.join(__dirname, "modules", "commands");
      const commands = new Map();

      if (!fs.existsSync(commandsDir))
        fs.mkdirSync(commandsDir, { recursive: true });

      for (const file of fs
        .readdirSync(commandsDir)
        .filter((f) => f.endsWith(".js"))) {
        const command = require(path.join(commandsDir, file));
        if (command.name && typeof command.execute === "function") {
          commands.set(command.name, command);
          console.log(`Loaded command: ${command.name}`);
        }
      }

      const listenersDir = path.join(__dirname, "modules", "events");
      const listeners = [];

      if (!fs.existsSync(listenersDir))
        fs.mkdirSync(listenersDir, { recursive: true });

      for (const file of fs
        .readdirSync(listenersDir)
        .filter((f) => f.endsWith(".js"))) {
        const listener = require(path.join(listenersDir, file));
        if (listener.name && typeof listener.onEvent === "function") {
          listeners.push(listener);
          console.log(`Loaded listener: ${listener.name}`);
        }
      }

      const botID = api.getCurrentUserID();

      api.listenMqtt(async (err, event) => {
        if (err || !event) return;

        const isWhitelisted = whitelist.has(event.threadID);
        const senderID = (event.senderID || event.author || "").toString();
        // Super admins can do anything, anywhere
        const isSuperAdmin =
          senderID === botID || owners.superAdmins.has(senderID);

        // Run event listeners only in chats the bot is listening to
        if (isWhitelisted) {
          for (const listener of listeners) {
            listener
              .onEvent({ api, event, owners })
              .catch((e) =>
                console.error(`Listener ${listener.name} error:`, e),
              );
          }
        }

        if (!event.body || event.type !== "message") return;
        if (!event.body.startsWith("/")) return;

        const args = event.body.slice(1).trim().split(/ +/);
        const commandName = args.shift().toLowerCase();
        const command = commands.get(commandName);
        if (!command) return;

        // In a non-whitelisted chat the only thing allowed is a super admin
        // enabling the chat via /chatstart. Every other command is blocked.
        if (!isWhitelisted && !(commandName === "chatstart" && isSuperAdmin)) {
          return;
        }

        try {
          await command.execute({
            api,
            event,
            args,
            commands,
            startTime,
            whitelist,
            saveWhitelist: () => saveAllowedChats(whitelist),
            owners,
            saveOwners: () => saveOwners(owners),
          });
        } catch (error) {
          console.error(`Error executing ${commandName}:`, error);
          api.sendMessageMqtt(
            "An error occurred while executing the command.",
            event.threadID,
            event.messageID,
          );
        }
      });
    },
  );
}

main();
