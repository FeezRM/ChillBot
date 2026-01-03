const { Readable } = require('stream');

function createWavHeader(options) {
	const numFrames = options.numFrames || 0;
	const numChannels = options.numChannels || 1;
	const sampleRate = options.sampleRate || 16000;
	const bytesPerSample = options.bytesPerSample || 2;
	const blockAlign = numChannels * bytesPerSample;
	const byteRate = sampleRate * blockAlign;
	const dataSize = numFrames * blockAlign;

	const buffer = Buffer.alloc(44);
	// RIFF chunk
	buffer.write('RIFF', 0);
	buffer.writeUInt32LE(36 + dataSize, 4);
	buffer.write('WAVE', 8);
	// fmt chunk
	buffer.write('fmt ', 12);
	buffer.writeUInt32LE(16, 16); // Subchunk1Size
	buffer.writeUInt16LE(1, 20); // AudioFormat (1 = PCM)
	buffer.writeUInt16LE(numChannels, 22);
	buffer.writeUInt32LE(sampleRate, 24);
	buffer.writeUInt32LE(byteRate, 28);
	buffer.writeUInt16LE(blockAlign, 32);
	buffer.writeUInt16LE(bytesPerSample * 8, 34); // BitsPerSample
	// data chunk
	buffer.write('data', 36);
	buffer.writeUInt32LE(dataSize, 40);

	return buffer;
}

module.exports = { createWavHeader, analyzeAudio, passesAudioFilters };

function analyzeAudio(audioBuffer) {
	const samples = new Int16Array(
		audioBuffer.buffer,
		audioBuffer.byteOffset,
		audioBuffer.byteLength / 2
	);
	
	// Calculate RMS energy
	let sum = 0;
	let maxAmplitude = 0;
	for (let i = 0; i < samples.length; i++) {
		const normalized = Math.abs(samples[i]) / 32768.0;
		sum += normalized * normalized;
		maxAmplitude = Math.max(maxAmplitude, normalized);
	}
	
	const rms = Math.sqrt(sum / samples.length);
	const db = rms > 0 ? 20 * Math.log10(rms) : -100;
	const durationSeconds = audioBuffer.length / (16000 * 2); // 16kHz mono, 2 bytes per sample
	
	return { db, durationSeconds, maxAmplitude, samples: samples.length };
}

function passesAudioFilters(audioBuffer) {
	const { db, durationSeconds, maxAmplitude } = analyzeAudio(audioBuffer);
	
	// Filter 1: Minimum duration (catches short clicks/glitches)
	if (durationSeconds < 0.5) {
		console.log(`[FILTER] Too short: ${durationSeconds.toFixed(2)}s`);
		return false;
	}
	
	// Filter 2: Minimum energy level (catches very quiet noise)
	if (db < -40) {
		console.log(`[FILTER] Too quiet: ${db.toFixed(2)}dB`);
		return false;
	}
	
	// Filter 3: Maximum duration (prevent runaway recording)
	if (durationSeconds > 60) {
		console.log(`[FILTER] Too long: ${durationSeconds.toFixed(2)}s`);
		return false;
	}
	
	// Filter 4: Detect flat/sustained noise (all samples similar = sustained noise like AC/fan)
	const samples = new Int16Array(
		audioBuffer.buffer,
		audioBuffer.byteOffset,
		audioBuffer.byteLength / 2
	);
	
	let variance = 0;
	const mean = samples.reduce((a, b) => a + b, 0) / samples.length;
	for (let i = 0; i < samples.length; i++) {
		variance += Math.pow(samples[i] - mean, 2);
	}
	variance /= samples.length;
	
	if (variance < 1000) {
		console.log(`[FILTER] Too flat (sustained noise): variance ${variance.toFixed(0)}`);
		return false;
	}
	
	console.log(`[AUDIO] ✓ Passed filters: ${db.toFixed(1)}dB, ${durationSeconds.toFixed(2)}s, variance ${variance.toFixed(0)}, peak ${(maxAmplitude * 100).toFixed(1)}%`);
	return true;
}
