"use strict";

const { resolveTargets } = require("../resolveTargets");

module.exports = {
  name: "nickallow",
  description: "Grant nickname freedom — usage: /nickallow @user (tag, reply, or userID)",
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
        "Couldn't find that user. Tag them (/nickallow @Name), reply to their message, or pass a userID.",
        event.threadID,
        event.messageID,
      );
    }

    for (const t of targets) owners.addNicknameAdmin(event.threadID, t.id);
    saveOwners();

    const label = targets.map((t) => t.name).join(", ");
    api.sendMessageMqtt(
      `${label} can now change nicknames freely in this chat.`,
      event.threadID,
      event.messageID,
    );
  },
};
