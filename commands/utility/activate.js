const { SlashCommandBuilder, MessageFlags } = require('discord.js');
const sessionManager = require('../../voice/sessionManager');

module.exports = {
	data: new SlashCommandBuilder()
		.setName('activate')
		.setDescription('Activates the voice assistant in your current voice channel.'),
	async execute(interaction) {
		await interaction.deferReply({ flags: MessageFlags.Ephemeral });

		const voiceChannel = interaction.member.voice.channel;
		if (!voiceChannel) {
			return interaction.editReply('You need to be in a voice channel to use this command!');
		}

		// Check permissions
		const permissions = voiceChannel.permissionsFor(interaction.client.user);
		if (!permissions.has('Connect') || !permissions.has('Speak')) {
			return interaction.editReply('I need the permissions to join and speak in your voice channel!');
		}

		try {
			await sessionManager.start(interaction.guild.id, voiceChannel, interaction.channel);
			await interaction.editReply(`Joined ${voiceChannel.name}! Use /record to start recording.`);
		} catch (error) {
			console.error(error);
			await interaction.editReply('Failed to join the voice channel.');
		}
	},
};
