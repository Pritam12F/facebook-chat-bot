"use strict";

module.exports = {
  name: "chatstart",
  description: "Start the bot in this chat (add it to the whitelist)",
  async execute({ api, event, whitelist, saveWhitelist, owners }) {
    if (event.senderID !== api.getCurrentUserID() && !owners.superAdmins.has(event.senderID)) {
      return api.sendMessageMqtt(
        "Only super admins can manage chat permissions.",
        event.threadID,
        event.messageID,
      );
    }

    if (whitelist.has(event.threadID)) {
      return api.sendMessageMqtt(
        "This chat is already enabled.",
        event.threadID,
        event.messageID,
      );
    }

    whitelist.add(event.threadID);
    saveWhitelist();
    api.sendMessageMqtt(
      "This chat is now enabled. The bot will respond here.",
      event.threadID,
      event.messageID,
    );
  },
};
