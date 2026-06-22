'use strict';

module.exports = {
  name: 'say',
  description: 'Repeats your message back to the chat',
  async execute({ api, event, args }) {
    if (args.length === 0) {
      return api.sendMessageMqtt('Usage: /say <message>', event.threadID, event.messageID);
    }
    api.sendMessageMqtt(args.join(' '), event.threadID);
  },
};
