"use strict";

const { resolveTargets } = require("../resolveTargets");

module.exports = {
  name: "nickban",
  description:
    "Ban user(s) from nickname changes, optionally set a name — /nickban @user | NewName (or reply / userID)",
  async execute({ api, event, args, owners, saveOwners }) {
    const botID = api.getCurrentUserID();

    if (event.senderID !== botID && !owners.superAdmins.has(event.senderID)) {
      return api.sendMessageMqtt(
        "Only super admins can manage nickname permissions.",
        event.threadID,
        event.messageID,
      );
    }

    // Separate the target spec from an optional new nickname.
    //   Reply:  /nickban [new name]        (target = replied-to sender)
    //   Tag/ID: /nickban @user | new name  ("|" splits target from new name)
    let targetArgs = args;
    let newName = null;

    if (event.messageReply && event.messageReply.senderID) {
      newName = args.join(" ").trim() || null;
    } else {
      const joined = args.join(" ");
      const sep = joined.indexOf("|");
      if (sep !== -1) {
        targetArgs = joined.slice(0, sep).trim().split(/ +/).filter(Boolean);
        newName = joined.slice(sep + 1).trim() || null;
      }
    }

    const targets = await resolveTargets(api, event, targetArgs);
    console.log(
      `[nickban] targetArgs=${JSON.stringify(targetArgs)} newName=${JSON.stringify(newName)} resolved=${JSON.stringify(targets)}`,
    );
    if (!targets.length) {
      return api.sendMessageMqtt(
        "Couldn't find that user. Tag them (/nickban @Name | NewName), reply to their message, or pass a userID.",
        event.threadID,
        event.messageID,
      );
    }

    for (const t of targets) owners.banNickname(event.threadID, t.id);
    saveOwners();

    // Optionally set a new nickname for each banned user
    if (newName) {
      for (const t of targets) {
        try {
          const result = await api.nickname(newName, event.threadID, t.id);
          console.log("[nickban] set nickname result:", JSON.stringify(result));
        } catch (e) {
          console.error("[nickban] Failed to set nickname:", e.message);
        }
      }
    }

    const label = targets.map((t) => t.name).join(", ");
    const suffix = newName ? ` Their nickname is now "${newName}".` : "";
    api.sendMessageMqtt(
      `${label} can no longer change any nickname in this chat, including their own.${suffix}`,
      event.threadID,
      event.messageID,
    );
  },
};
