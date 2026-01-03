const { SlashCommandBuilder, MessageFlags } = require('discord.js');
const sessionManager = require('../../voice/sessionManager');

module.exports = {
	data: new SlashCommandBuilder()
		.setName('record')
		.setDescription('Start recording your audio manually.'),
	async execute(interaction) {
		await interaction.deferReply({ flags: MessageFlags.Ephemeral });

		const guildId = interaction.guild.id;
		const session = sessionManager.sessions.get(guildId);

		if (!session) {
			return interaction.editReply('No active voice assistant session found. Use /activate first.');
		}

		const success = session.startContinuousMode(interaction.user.id);
		if (success) {
			await interaction.editReply('🎙️ Continuous conversation mode started! Speak naturally and I\'ll respond after detecting silence. Use /stop-record to end the conversation.');
		} else {
			await interaction.editReply('Already in conversation mode! Use /stop-record to end it first.');
		}
	},
};
