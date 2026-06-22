"use strict";

// Resolve command targets to { id, name } from, in priority order:
//   1. a replied-to message (reply to the person, then run the command)
//   2. pure numeric user IDs typed directly
//   3. @name / name text matched against the chat's members (real names and
//      current nicknames) — this is what makes tagging work even though
//      Facebook doesn't attach mention metadata to command messages.
async function resolveTargets(api, event, args) {
  let info = null;
  const getInfo = async () => {
    if (!info) {
      try {
        info = await api.getThreadInfo(event.threadID);
      } catch {
        info = { userInfo: [], nicknames: {} };
      }
    }
    return info;
  };
  const labelFor = (id) => {
    const u = ((info && info.userInfo) || []).find(
      (m) => m.id.toString() === id.toString(),
    );
    return u ? u.name || u.firstName || id.toString() : id.toString();
  };

  // 1. Reply to someone's message
  if (event.messageReply && event.messageReply.senderID) {
    await getInfo();
    const id = event.messageReply.senderID.toString();
    return [{ id, name: labelFor(id) }];
  }

  const raw = args.join(" ").trim();
  if (!raw) return [];

  // 2. Pure numeric IDs (one or more, space-separated)
  if (/^\d+(\s+\d+)*$/.test(raw)) {
    await getInfo();
    return raw.split(/\s+/).map((id) => ({ id, name: labelFor(id) }));
  }

  // 3. @name text → match against members
  const queries = raw
    .split("@")
    .map((s) => s.trim())
    .filter(Boolean);
  if (!queries.length) return [];

  await getInfo();
  const members = info.userInfo || [];
  const nickById = info.nicknames || {};

  const out = [];
  for (const q of queries) {
    const ql = q.toLowerCase();
    const match =
      members.find((u) => (u.name || "").toLowerCase() === ql) ||
      members.find((u) => (nickById[u.id] || "").toLowerCase() === ql) ||
      members.find((u) => (u.name || "").toLowerCase().startsWith(ql)) ||
      members.find((u) => (u.firstName || "").toLowerCase() === ql);
    if (match && !out.some((t) => t.id === match.id.toString())) {
      out.push({
        id: match.id.toString(),
        name: match.name || match.firstName || match.id.toString(),
      });
    }
  }
  return out;
}

module.exports = { resolveTargets };
