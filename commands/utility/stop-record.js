const { SlashCommandBuilder, MessageFlags } = require('discord.js');
const sessionManager = require('../../voice/sessionManager');

module.exports = {
	data: new SlashCommandBuilder()
		.setName('stop-record')
		.setDescription('Stop recording and process audio.'),
	async execute(interaction) {
		await interaction.deferReply({ flags: MessageFlags.Ephemeral });

		const guildId = interaction.guild.id;
		const session = sessionManager.sessions.get(guildId);

		if (!session) {
			return interaction.editReply('No active voice assistant session found.');
		}

		const success = session.stopContinuousMode(interaction.user.id);
		if (success) {
			await interaction.editReply('🛑 Conversation ended. Thanks for chatting!');
		} else {
			await interaction.editReply('No active conversation found.');
		}
	},
};
