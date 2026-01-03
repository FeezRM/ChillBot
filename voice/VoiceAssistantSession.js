const { createAudioPlayer, createAudioResource, NoSubscriberBehavior, AudioPlayerStatus, StreamType } = require('@discordjs/voice');
const prism = require('prism-media');
const { spawn } = require('child_process');
const ffmpegPath = require('ffmpeg-static');
const { transcribeAudio, getLLMResponse, generateTTS } = require('./services');
const { passesAudioFilters, createWavHeader } = require('./audioUtils');

class VoiceAssistantSession {
	constructor(connection, textChannel) {
		this.connection = connection;
		this.textChannel = textChannel;
		this.player = createAudioPlayer({
			behaviors: {
				noSubscriber: NoSubscriberBehavior.Play,
			},
		});
		this.connection.subscribe(this.player);

		this.isListening = true;
		this.processing = false;
		this.history = [];
		this.activeSubscriptions = new Set();
		this.manualStreams = new Map();
		
		// Continuous conversation mode
		this.continuousMode = false;
		this.silenceTimer = null;
		this.silenceThreshold = 2000; // 2 seconds of silence
		this.currentUtteranceChunks = [];
		this.hasAudioInCurrentUtterance = false;
		
		// Disable automatic listening - manual control only
		this.connection.receiver.speaking.on('start', () => {
			// No auto-listening, use /record instead
		});

		this.player.on(AudioPlayerStatus.Idle, () => {
			this.processing = false;
			
			// In continuous mode, restart listening after bot speaks
			if (this.continuousMode) {
				console.log('Bot finished speaking, ready for next utterance');
				this.resetUtteranceState();
			}
		});
	}

	// Shared method to process audio buffer (STT -> LLM -> TTS)
	async processAudioBuffer(audioBuffer) {
		try {
			this.processing = true;
			console.log('Transcribing...');
			const text = await transcribeAudio(audioBuffer);
			if (!text || text.trim().length < 2) {
				this.processing = false;
				console.log('No transcription result');
				return;
			}
			console.log(`User said: ${text}`);
			
			console.log('Getting LLM response...');
			const responseText = await getLLMResponse(text, this.history, 'User');
			this.history.push({ role: 'user', content: text });
			this.history.push({ role: 'assistant', content: responseText });
			
			// Keep last 10 exchanges (20 messages) for better context
			const MAX_MESSAGES = 20;
			if (this.history.length > MAX_MESSAGES) {
				this.history = this.history.slice(-MAX_MESSAGES);
			}
			
			console.log(`AI said: ${responseText}`);

			console.log('Generating TTS...');
			const audioStream = await generateTTS(responseText);
			
			const resource = createAudioResource(audioStream, {
				inputType: StreamType.Arbitrary,
			});
			
			this.player.play(resource);
			
		} catch (error) {
			console.error('Error in voice pipeline:', error);
			this.processing = false;
		}
	}

	// Helper: Reset state for next utterance in continuous mode
	resetUtteranceState() {
		this.currentUtteranceChunks = [];
		this.hasAudioInCurrentUtterance = false;
		if (this.silenceTimer) {
			clearTimeout(this.silenceTimer);
			this.silenceTimer = null;
		}
	}

	// Helper: Process current utterance after silence detected
	async processCurrentUtterance() {
		if (this.processing || this.currentUtteranceChunks.length === 0) {
			return;
		}
		
		// Filter 1: Minimum chunk count (filters single-packet glitches)
		const MIN_CHUNKS = 3;
		if (this.currentUtteranceChunks.length < MIN_CHUNKS) {
			console.log(`[FILTER] Only ${this.currentUtteranceChunks.length} chunks, too short`);
			this.resetUtteranceState();
			return;
		}
		
		console.log(`Processing utterance with ${this.currentUtteranceChunks.length} chunks`);
		
		// Concatenate raw PCM chunks
		const rawPCM = Buffer.concat(this.currentUtteranceChunks);
		
		// Filter 1.5: Buffer size safety check (prevent memory overflow)
		const MAX_BUFFER_SIZE = 10 * 1024 * 1024; // 10MB max
		if (rawPCM.length > MAX_BUFFER_SIZE) {
			console.log(`[FILTER] Buffer size exceeded: ${(rawPCM.length / 1024 / 1024).toFixed(2)}MB`);
			this.resetUtteranceState();
			return;
		}
		
		// Create proper WAV file with header
		const numFrames = rawPCM.length / 2; // 16-bit samples
		const wavHeader = createWavHeader({
			numFrames: numFrames,
			numChannels: 1,
			sampleRate: 16000,
			bytesPerSample: 2
		});
		
		// Combine header + audio data
		const audioBuffer = Buffer.concat([wavHeader, rawPCM]);
		console.log(`Created WAV file: ${audioBuffer.length} bytes (${rawPCM.length} PCM + 44 header)`);
		
		// Filter 2: Audio quality analysis (energy, duration, variance)
		// Note: passesAudioFilters analyzes the raw PCM, not the header
		if (!passesAudioFilters(rawPCM)) {
			console.log('[FILTER] Audio failed quality checks, skipping transcription');
			this.resetUtteranceState();
			return;
		}
		
		this.resetUtteranceState();
		await this.processAudioBuffer(audioBuffer);
	}

	// Start continuous conversation mode
	startContinuousMode(userId) {
		const recordingKey = 'all_users';
		
		if (this.continuousMode) {
			return false; // Already in continuous mode
		}

		console.log(`Starting continuous conversation mode`);
		this.continuousMode = true;
		this.activeSubscriptions.add(recordingKey);
		this.resetUtteranceState();

		// Create FFmpeg to collect audio
		const ffmpeg = spawn(ffmpegPath, [
			'-f', 's16le', '-ar', '48000', '-ac', '2', '-i', 'pipe:0',
			'-f', 'wav', '-ar', '16000', '-ac', '1', 'pipe:1',
		]);

		ffmpeg.stdout.on('data', (chunk) => {
			// Only collect audio if not processing (prevents echo)
			if (!this.processing && this.continuousMode) {
				console.log(`Received audio chunk: ${chunk.length} bytes`);
				this.currentUtteranceChunks.push(chunk);
				this.hasAudioInCurrentUtterance = true;
				
				// Reset silence timer - user is still speaking
				if (this.silenceTimer) {
					clearTimeout(this.silenceTimer);
				}
				
				// Start silence detection
				this.silenceTimer = setTimeout(() => {
					if (this.hasAudioInCurrentUtterance && !this.processing) {
						console.log('Silence detected, processing utterance...');
						this.processCurrentUtterance();
					}
				}, this.silenceThreshold);
			}
		});

		const userStreams = new Map();

		// Subscribe to all users who start speaking
		const speakingListener = (speakingUserId) => {
			// Ignore if bot is processing/speaking (echo prevention)
			if (this.processing || userStreams.has(speakingUserId)) return;
			
			console.log(`User started speaking: ${speakingUserId}`);
			const opusStream = this.connection.receiver.subscribe(speakingUserId, {
				end: {
					behavior: 'manual'
				}
			});
			
			const decoder = new prism.opus.Decoder({ rate: 48000, channels: 2, frameSize: 960 });
			opusStream.pipe(decoder).pipe(ffmpeg.stdin, { end: false });
			
			decoder.on('error', (e) => {
				if (!e.message.includes('corrupted')) {
					console.error('Decoder Error:', e.message);
				}
			});
			
			userStreams.set(speakingUserId, { opusStream, decoder });
		};

		this.connection.receiver.speaking.on('start', speakingListener);

		this.manualStreams.set(recordingKey, { ffmpeg, userStreams, speakingListener });
		return true;
	}

	// Stop continuous conversation mode
	stopContinuousMode(userId) {
		if (!this.continuousMode) {
			return false;
		}
		
		const recordingKey = 'all_users';
		const streamInfo = this.manualStreams.get(recordingKey);
		if (!streamInfo) return false;

		const { ffmpeg, userStreams, speakingListener } = streamInfo;
		console.log(`Stopping continuous mode (captured ${userStreams.size} users)`);

		// Disable continuous mode
		this.continuousMode = false;
		
		// Clear silence timer
		if (this.silenceTimer) {
			clearTimeout(this.silenceTimer);
			this.silenceTimer = null;
		}

		// Stop listening for new speakers
		this.connection.receiver.speaking.off('start', speakingListener);

		// Close all user streams
		for (const [uid, { opusStream }] of userStreams) {
			opusStream.destroy();
		}
		
		this.activeSubscriptions.delete('all_users');
		this.manualStreams.delete('all_users');
		this.currentUtteranceChunks = [];
		
		console.log('Continuous conversation mode stopped');
		return true;
	}

	destroy() {
		this.player.stop();
		this.isListening = false;
		this.continuousMode = false;
		
		// Clear silence timer
		if (this.silenceTimer) {
			clearTimeout(this.silenceTimer);
		}
		
		// Clean up any manual streams
		for (const [userId, info] of this.manualStreams) {
			if (info.opusStream) {
				info.opusStream.destroy();
			}
		}
		this.manualStreams.clear();
	}
}

module.exports = VoiceAssistantSession;
