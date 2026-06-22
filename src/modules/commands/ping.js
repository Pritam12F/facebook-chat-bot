"use strict";

module.exports = {
  name: "ping",
  description: "Checks if the bot is alive",
  async execute({ api, event }) {
    api.sendMessageMqtt("Pong!", event.threadID, event.messageID);
  },
};
