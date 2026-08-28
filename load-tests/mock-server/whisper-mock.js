#!/usr/bin/env node
/**
 * whisper-mock.js — Local mock server for OpenAI Whisper API.
 *
 * Mimics POST /v1/audio/transcriptions with realistic latency (3–8 seconds)
 * so that load tests validate the transcription SLA without incurring real
 * API costs or depending on network connectivity.
 *
 * The mock accepts any Bearer token and ignores the actual audio content —
 * it always returns a pre-canned transcript to keep the test deterministic.
 *
 * Usage:
 *   node load-tests/mock-server/whisper-mock.js
 *
 * Then configure the ThoughtFlow API:
 *   WHISPER_API_URL=http://localhost:8081/v1/audio/transcriptions
 *   OPENAI_API_KEY=mock-key-not-validated
 *
 * Environment variables:
 *   WHISPER_MOCK_PORT    — Listening port (default: 8081)
 *   WHISPER_MIN_DELAY_MS — Minimum response delay ms (default: 3000)
 *   WHISPER_MAX_DELAY_MS — Maximum response delay ms (default: 8000)
 */

'use strict';

const http = require('http');

const PORT        = parseInt(process.env.WHISPER_MOCK_PORT     || '8081');
const MIN_DELAY   = parseInt(process.env.WHISPER_MIN_DELAY_MS  || '3000');
const MAX_DELAY   = parseInt(process.env.WHISPER_MAX_DELAY_MS  || '8000');

// Representative transcripts covering all system categories.
// Rotated round-robin so each request returns a different response, which
// exercises the full categorization pipeline downstream.
const MOCK_TRANSCRIPTS = [
  'Remember to review the quarterly budget proposal before Friday\'s all-hands meeting',
  'Pick up groceries after work — need milk, eggs, sourdough bread, and ground coffee',
  'Idea for improving the onboarding flow: add contextual tooltips to each screen',
  'Schedule a follow-up meeting with engineering about the deployment pipeline refactor',
  'Book the dentist appointment for next month, the checkup is already six months overdue',
  'Research deep focus productivity techniques and write a blog post about the findings',
  'Call mom on Sunday to catch up and discuss the holiday travel plans',
  'Look into ergonomic standing desk options, my back has been bothering me this week',
  'Draft the Q3 retrospective post covering the lessons from the database migration',
  'Review the open pull requests before standup, three have been waiting since Monday',
];

let transcriptIndex = 0;

/**
 * Returns a random integer between min and max (inclusive).
 */
function randomBetween(min, max) {
  return Math.floor(Math.random() * (max - min + 1)) + min;
}

/**
 * Consumes all chunks from the incoming request stream.
 * Whisper receives multipart/form-data; we discard the body since the mock
 * returns a fixed response regardless of content.
 */
function drainRequest(req) {
  return new Promise((resolve) => {
    req.resume();
    req.on('end', resolve);
    req.on('error', resolve);
  });
}

const server = http.createServer(async (req, res) => {
  // Drain the request body regardless of outcome (prevents socket hangs)
  await drainRequest(req);

  // ── Routing ────────────────────────────────────────────────────────────────
  if (req.method === 'POST' && req.url === '/v1/audio/transcriptions') {
    const delayMs = randomBetween(MIN_DELAY, MAX_DELAY);

    setTimeout(() => {
      const transcript = MOCK_TRANSCRIPTS[transcriptIndex % MOCK_TRANSCRIPTS.length];
      transcriptIndex++;

      // Approximate duration based on word count (avg 130 words/min speaking pace)
      const wordCount = transcript.split(/\s+/).length;
      const durationSeconds = (wordCount / 130) * 60;

      const body = JSON.stringify({
        text: transcript,
        language: 'en',
        duration: parseFloat(durationSeconds.toFixed(2)),
      });

      res.writeHead(200, {
        'Content-Type': 'application/json',
        'Content-Length': Buffer.byteLength(body),
        'X-Mock-Delay-Ms': String(delayMs),
      });
      res.end(body);

      process.stdout.write(
        `[whisper-mock] POST /v1/audio/transcriptions → 200 (${delayMs}ms delay)\n`,
      );
    }, delayMs);

  } else {
    // Return 404 for any unexpected path so test scripts fail fast
    const body = JSON.stringify({ error: { message: `Not found: ${req.method} ${req.url}` } });
    res.writeHead(404, { 'Content-Type': 'application/json' });
    res.end(body);
    process.stdout.write(`[whisper-mock] ${req.method} ${req.url} → 404\n`);
  }
});

server.listen(PORT, '0.0.0.0', () => {
  process.stdout.write(
    `[whisper-mock] Listening on port ${PORT}\n` +
    `[whisper-mock] Simulated latency: ${MIN_DELAY}–${MAX_DELAY}ms\n` +
    `[whisper-mock] Set WHISPER_API_URL=http://localhost:${PORT}/v1/audio/transcriptions in the API env\n`,
  );
});

server.on('error', (err) => {
  process.stderr.write(`[whisper-mock] Server error: ${err.message}\n`);
  process.exit(1);
});

// Graceful shutdown on SIGTERM/SIGINT (important for CI environments)
function shutdown(signal) {
  process.stdout.write(`\n[whisper-mock] Received ${signal} — shutting down\n`);
  server.close(() => process.exit(0));
}
process.on('SIGTERM', () => shutdown('SIGTERM'));
process.on('SIGINT',  () => shutdown('SIGINT'));
