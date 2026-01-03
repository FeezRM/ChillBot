// clear-global-commands.js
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

if (!token || !clientId) throw new Error('Missing token/clientId (set env vars or config.json)');

const rest = new REST({ version: '10' }).setToken(token);

(async () => {
  await rest.put(Routes.applicationCommands(clientId), { body: [] }); // wipes GLOBAL commands
  console.log('Cleared global application commands.');
})();