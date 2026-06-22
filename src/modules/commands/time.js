'use strict';

module.exports = {
  name: 'time',
  description: 'Shows the current date and time',
  async execute({ api, event }) {
    const now = new Date();
    const formatted = now.toLocaleString('en-US', {
      weekday: 'long',
      year: 'numeric',
      month: 'long',
      day: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
      timeZoneName: 'short',
    });
    api.sendMessageMqtt(`Current time: ${formatted}`, event.threadID, event.messageID);
  },
};
