const { REST, Routes } = require('discord.js');
require('dotenv').config();
const { clientId, guildId } = require('./config.json');
const token = process.env.DISCORD_TOKEN;
const fs = require('node:fs');
const path = require('node:path');

const commands = [];
const seenCommandNames = new Set();
// Grab all the command folders from the commands directory you created earlier
const foldersPath = path.join(__dirname, 'commands');
const commandFolders = fs.readdirSync(foldersPath);

for (const folder of commandFolders) {
	// Grab all the command files from the commands directory you created earlier
	const commandsPath = path.join(foldersPath, folder);
	const commandFiles = fs.readdirSync(commandsPath).filter((file) => file.endsWith('.js'));
	// Grab the SlashCommandBuilder#toJSON() output of each command's data for deployment
	for (const file of commandFiles) {
		const filePath = path.join(commandsPath, file);
		const command = require(filePath);
		if ('data' in command && 'execute' in command) {
			const commandName = command.data?.name;
			if (typeof commandName !== 'string' || !commandName.length) {
				console.log(`[WARNING] The command at ${filePath} is missing a valid name.`);
				continue;
			}

			if (seenCommandNames.has(commandName)) {
				console.log(`[WARNING] Duplicate command name "${commandName}" found at ${filePath}. Skipping duplicate.`);
				continue;
			}
			seenCommandNames.add(commandName);
			commands.push(command.data.toJSON());
		} else {
			console.log(`[WARNING] The command at ${filePath} is missing a required "data" or "execute" property.`);
		}
	}
}

// Construct and prepare an instance of the REST module
const rest = new REST().setToken(token);

// and deploy your commands!
(async () => {
	try {
		console.log(`Started refreshing ${commands.length} application (/) commands.`);

		// Use guild commands for near-instant availability while developing
		const data = await rest.put(Routes.applicationGuildCommands(clientId, guildId), {
			body: commands,
		});

		console.log(`Successfully reloaded ${data.length} application (/) commands.`);
	} catch (error) {
		// And of course, make sure you catch and log any errors!
		console.error(error);
	}
})();