"use strict";

const { resolveTargets } = require("../resolveTargets");

module.exports = {
  name: "nickdeny",
  description: "Revoke nickname freedom — usage: /nickdeny @user (tag, reply, or userID)",
  async execute({ api, event, args, owners, saveOwners }) {
    const botID = api.getCurrentUserID();

    if (event.senderID !== botID && !owners.superAdmins.has(event.senderID)) {
      return api.sendMessageMqtt(
        "Only super admins can manage nickname permissions.",
        event.threadID,
        event.messageID,
      );
    }

    const targets = await resolveTargets(api, event, args);
    if (!targets.length) {
      return api.sendMessageMqtt(
        "Couldn't find that user. Tag them (/nickdeny @Name), reply to their message, or pass a userID.",
        event.threadID,
        event.messageID,
      );
    }

    for (const t of targets) owners.removeNicknameAdmin(event.threadID, t.id);
    saveOwners();

    const label = targets.map((t) => t.name).join(", ");
    api.sendMessageMqtt(
      `${label} can no longer change nicknames freely in this chat.`,
      event.threadID,
      event.messageID,
    );
  },
};
