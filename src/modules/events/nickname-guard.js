"use strict";

// threadID -> Map(participantID -> last known good nickname)
const knownNicknames = new Map();
const loadedThreads = new Set();
const loadingThreads = new Set();

// Snapshot the current nicknames of a thread (once), so we know the "good"
// state before anyone tampers with it. Runs off regular messages too.
async function warmThread(api, threadID) {
  if (loadedThreads.has(threadID) || loadingThreads.has(threadID)) return;
  loadingThreads.add(threadID);
  try {
    const info = await api.getThreadInfo(threadID);
    const map = new Map(Object.entries(info.nicknames || {}));
    knownNicknames.set(threadID, map);
    loadedThreads.add(threadID);
    console.log(
      `[nickname-guard] Snapshotted ${map.size} nickname(s) for thread ${threadID}`,
    );
  } catch (e) {
    console.error("[nickname-guard] Failed to load thread info:", e.message);
  } finally {
    loadingThreads.delete(threadID);
  }
}

function getKnown(threadID) {
  let map = knownNicknames.get(threadID);
  if (!map) {
    map = new Map();
    knownNicknames.set(threadID, map);
  }
  return map;
}

module.exports = {
  name: "nickname-guard",
  description: "Reverts nickname changes from unauthorized users",

  async onEvent({ api, event, owners }) {
    const threadID = event.threadID;
    if (!threadID) return;

    // For any non-nickname event, opportunistically snapshot the thread so we
    // capture the correct nicknames before any tampering happens.
    if (event.logMessageType !== "log:user-nickname") {
      warmThread(api, threadID);
      return;
    }

    const { logMessageData } = event;
    if (!logMessageData) return;

    const participantID = (logMessageData.participant_id || "").toString();
    const newNickname = logMessageData.nickname || "";
    // actorFbId can be a number — normalize to string
    const changer = (event.author || event.senderID || "").toString();
    if (!participantID) return;

    // Was this thread snapshotted BEFORE this event? If not, any nickname we
    // fetch now is already tainted by this very change and can't be trusted.
    const hadCleanSnapshot = loadedThreads.has(threadID);

    // Make sure we have member names (and a baseline) available
    await warmThread(api, threadID);
    const known = getKnown(threadID);

    const botID = api.getCurrentUserID();
    // Super admins (global) and this chat's nickname admins may change anyone's
    // nickname freely
    const isAuthorized =
      changer === botID ||
      owners.superAdmins.has(changer) ||
      owners.isNicknameAdmin(threadID, changer);
    // Banned-in-this-chat users may not change any nickname, not even their own
    const isBanned = owners.isNicknameBanned(threadID, changer);
    const isSelfChange = changer === participantID;

    // Authorized users — and non-banned users editing their own nickname — are
    // legitimate; accept and remember.
    if (isAuthorized || (isSelfChange && !isBanned)) {
      if (newNickname) known.set(participantID, newNickname);
      else known.delete(participantID);
      return;
    }

    // Unauthorized change of someone else's nickname — revert it. Restore the
    // member's previous nickname if we recorded one before this event;
    // otherwise clear it (empty string) so a member who had no nickname goes
    // back to having none.
    const target = hadCleanSnapshot ? known.get(participantID) || "" : "";
    if (newNickname === target) return;

    console.log(
      `[nickname-guard] Unauthorized change by ${changer} — reverting ${participantID} in ${threadID}: "${newNickname}" -> "${target}"`,
    );

    try {
      const result = await api.nickname(target, threadID, participantID);
      console.log("[nickname-guard] Revert sent:", JSON.stringify(result));
    } catch (e) {
      console.error("[nickname-guard] Failed to revert nickname:", e.message);
    }
  },
};
