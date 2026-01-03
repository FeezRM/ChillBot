// clear-guild-commands.js
const { REST, Routes } = require('discord.js');

let config = {};
try {
  config = require('./config.json');
} catch {
  config = {};
}

require('dotenv').config();
const { clientId, guildId } = require('./config.json');
const token = process.env.DISCORD_TOKEN;

if (!token || !clientId || !guildId) throw new Error('Missing token/clientId/guildId (set env vars or config.json)');

const rest = new REST({ version: '10' }).setToken(token);

(async () => {
  await rest.put(Routes.applicationGuildCommands(clientId, guildId), { body: [] }); // wipes GUILD commands
  console.log('Cleared guild application commands.');
})();