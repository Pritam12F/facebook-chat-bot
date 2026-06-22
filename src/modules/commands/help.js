'use strict';

module.exports = {
  name: 'help',
  description: 'Lists all available commands',
  async execute({ api, event, commands }) {
    if (!commands || commands.size === 0) {
      return api.sendMessageMqtt('No commands loaded.', event.threadID, event.messageID);
    }
    const lines = ['Available commands:'];
    for (const [name, cmd] of commands) {
      lines.push(`  /${name} — ${cmd.description || 'No description'}`);
    }
    api.sendMessageMqtt(lines.join('\n'), event.threadID, event.messageID);
  },
};
