const { GoogleGenerativeAI } = require('@google/generative-ai');
const { createClient } = require('@deepgram/sdk');
const gtts = require('gtts');
const { Readable } = require('stream');
const { promisify } = require('util');
const { spawn } = require('child_process');
const ffmpegPath = require('ffmpeg-static');
const fs = require('fs');
const path = require('path');
require('dotenv').config();

const genAI = new GoogleGenerativeAI(process.env.GEMINI_API_KEY);
const deepgram = createClient(process.env.DEEPGRAM_API_KEY);

async function transcribeAudio(audioBuffer) {
	try {
		const { result, error } = await deepgram.listen.prerecorded.transcribeFile(
			audioBuffer,
			{
				model: 'nova-2',
				smart_format: true,
				language: 'en',
				vad_events: true, // Voice Activity Detection
				endpointing: 500, // Auto-detect 500ms speech gaps
			}
		);

		if (error) {
			console.error('Deepgram error:', error);
			return '';
		}

		const transcript = result?.results?.channels[0]?.alternatives[0]?.transcript || '';
		const confidence = result?.results?.channels[0]?.alternatives[0]?.confidence || 0;
		
		// Secondary filter: reject low-confidence transcriptions (likely noise)
		if (transcript && confidence < 0.4) {
			console.log(`[DEEPGRAM] Low confidence (${confidence.toFixed(2)}), likely noise`);
			return '';
		}
		
		if (transcript) {
			console.log(`[DEEPGRAM] Confidence: ${confidence.toFixed(2)}`);
		}
		
		return transcript.trim();
	} catch (error) {
		console.error('Transcription error:', error);
		return '';
	}
}

async function getLLMResponse(text, history = [], userName = 'the user') {
	const model = genAI.getGenerativeModel({ 
		model: 'gemini-2.5-flash-lite',
		generationConfig: {
			maxOutputTokens: 300, // ~10 sentences max
			temperature: 0.9, // More creative and varied
			topP: 0.95, // Nucleus sampling for natural variety
			topK: 40, // Balanced randomness
		}
	});
	
	// Read custom prompt from prompt.txt
	const promptPath = path.join(__dirname, '..', 'prompt.txt');
	let systemPrompt = 'You are a helpful voice assistant in a Discord server. Keep your responses concise and conversational.';
	
	try {
		systemPrompt = fs.readFileSync(promptPath, 'utf-8').trim();
	} catch (error) {
		console.log('Using default prompt (prompt.txt not found)');
	}
	
	// Build conversation context
	const currentTime = new Date().toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' });
	let conversationContext = systemPrompt + '\n\n';
	conversationContext += `[Current time: ${currentTime}]\n`;
	conversationContext += `[Speaking with: ${userName}]\n\n`;
	
	for (const msg of history) {
		if (msg.role === 'user') {
			conversationContext += `User: ${msg.content}\n`;
		} else if (msg.role === 'assistant') {
			conversationContext += `Assistant: ${msg.content}\n`;
		}
	}
	
	conversationContext += `User: ${text}\nAssistant:`;
	
	try {
		const result = await model.generateContent(conversationContext);
		const response = await result.response;
		return response.text();
	} catch (error) {
		if (error.message?.includes('429') || error.message?.includes('quota')) {
			console.error('Rate limited. Waiting before retry...');
			return 'I\'m receiving too many requests right now. Please try again in a moment.';
		}
		throw error;
	}
}

async function generateTTS(text) {
	// Use gtts for free Google Text-to-Speech
	const tts = new gtts(text, 'en');
	const tempFile = path.join(__dirname, `tts_${Date.now()}.mp3`);
	
	// Save to temp file
	const save = promisify(tts.save.bind(tts));
	await save(tempFile);
	
	// Speed up audio using ffmpeg (1.25x speed)
	const ffmpeg = spawn(ffmpegPath, [
		'-i', tempFile,
		'-filter:a', 'atempo=1.5',
		'-f', 'mp3',
		'pipe:1'
	]);
	
	// Clean up temp file after a delay
	setTimeout(() => {
		fs.unlink(tempFile, () => {});
	}, 5000);
	
	return ffmpeg.stdout;
}

module.exports = { transcribeAudio, getLLMResponse, generateTTS };
