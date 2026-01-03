const { joinVoiceChannel, getVoiceConnection, VoiceConnectionStatus, entersState } = require('@discordjs/voice');
const VoiceAssistantSession = require('./VoiceAssistantSession');

class SessionManager {
	constructor() {
		this.sessions = new Map();
	}

	async start(guildId, voiceChannel, textChannel) {
		// If a session exists, stop it first (or just return)
		if (this.sessions.has(guildId)) {
			// For now, let's just restart it or ignore
			// this.stop(guildId);
		}

		const connection = joinVoiceChannel({
			channelId: voiceChannel.id,
			guildId: guildId,
			adapterCreator: voiceChannel.guild.voiceAdapterCreator,
			selfDeaf: false,
			selfMute: false,
		});

		try {
			console.log('Waiting for connection to be ready...');
			await entersState(connection, VoiceConnectionStatus.Ready, 20_000);
			console.log('Connection ready!');
			const session = new VoiceAssistantSession(connection, textChannel);
			this.sessions.set(guildId, session);
			
			connection.on(VoiceConnectionStatus.Disconnected, async () => {
				try {
					await Promise.race([
						entersState(connection, VoiceConnectionStatus.Signalling, 5_000),
						entersState(connection, VoiceConnectionStatus.Connecting, 5_000),
					]);
					// Seems to be reconnecting to a new channel - ignore disconnect
				} catch (error) {
					// Seems to be a real disconnect which SHOULDN'T be recovered from
					this.stop(guildId);
				}
			});

		} catch (error) {
			connection.destroy();
			throw error;
		}
	}

	stop(guildId) {
		const session = this.sessions.get(guildId);
		if (session) {
			session.destroy();
			this.sessions.delete(guildId);
		}
		
		const connection = getVoiceConnection(guildId);
		if (connection) {
			connection.destroy();
		}
	}
}

module.exports = new SessionManager();
