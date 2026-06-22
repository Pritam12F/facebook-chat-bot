'use strict';

module.exports = {
  name: 'uptime',
  description: 'Shows how long the bot has been running',
  async execute({ api, event, startTime }) {
    const elapsed = Date.now() - startTime;
    const totalSeconds = Math.floor(elapsed / 1000);
    const days = Math.floor(totalSeconds / 86400);
    const hours = Math.floor((totalSeconds % 86400) / 3600);
    const minutes = Math.floor((totalSeconds % 3600) / 60);
    const seconds = totalSeconds % 60;

    const parts = [];
    if (days > 0) parts.push(`${days}d`);
    if (hours > 0) parts.push(`${hours}h`);
    if (minutes > 0) parts.push(`${minutes}m`);
    parts.push(`${seconds}s`);

    api.sendMessageMqtt(`Bot uptime: ${parts.join(' ')}`, event.threadID, event.messageID);
  },
};
