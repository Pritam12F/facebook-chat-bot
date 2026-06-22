"use strict";

module.exports = {
  name: "chatstop",
  description: "Stop the bot in this chat (remove it from the whitelist)",
  async execute({ api, event, whitelist, saveWhitelist, owners }) {
    if (event.senderID !== api.getCurrentUserID() && !owners.superAdmins.has(event.senderID)) {
      return api.sendMessageMqtt(
        "Only super admins can manage chat permissions.",
        event.threadID,
        event.messageID,
      );
    }

    if (!whitelist.has(event.threadID)) {
      return api.sendMessageMqtt(
        "This chat is not in the whitelist.",
        event.threadID,
        event.messageID,
      );
    }

    whitelist.delete(event.threadID);
    saveWhitelist();
    api.sendMessageMqtt(
      "This chat has been disabled. The bot will no longer respond here.",
      event.threadID,
      event.messageID,
    );
  },
};
