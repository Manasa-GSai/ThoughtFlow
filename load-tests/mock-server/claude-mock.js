#!/usr/bin/env node
/**
 * claude-mock.js — Local mock server for Anthropic Claude API.
 *
 * Mimics POST /v1/messages with realistic latency (200–500 milliseconds) so
 * that load tests validate the AI categorization SLA without incurring real
 * API costs or depending on Anthropic's availability.
 *
 * The mock accepts any x-api-key header, parses the incoming message content,
 * and returns a deterministic categorization response in the exact format the
 * ThoughtFlow categorization service expects.
 *
 * Usage:
 *   node load-tests/mock-server/claude-mock.js
 *
 * Then configure the ThoughtFlow API:
 *   CLAUDE_API_URL=http://localhost:8082/v1/messages
 *   ANTHROPIC_API_KEY=mock-key-not-validated
 *
 * Environment variables:
 *   CLAUDE_MOCK_PORT    — Listening port (default: 8082)
 *   CLAUDE_MIN_DELAY_MS — Minimum response delay ms (default: 200)
 *   CLAUDE_MAX_DELAY_MS — Maximum response delay ms (default: 500)
 */

'use strict';

const http = require('http');

const PORT      = parseInt(process.env.CLAUDE_MOCK_PORT     || '8082');
const MIN_DELAY = parseInt(process.env.CLAUDE_MIN_DELAY_MS  || '200');
const MAX_DELAY = parseInt(process.env.CLAUDE_MAX_DELAY_MS  || '500');

// Realistic categorization results that cover all system categories.
// Rotated round-robin so the downstream database sees varied category data,
// which makes the search/filter tests more realistic.
const MOCK_CATEGORIZATIONS = [
  { category: 'work',    confidence: 0.94, tags: ['meeting', 'planning', 'deadline'],    sentiment: 'neutral' },
  { category: 'errands', confidence: 0.91, tags: ['shopping', 'groceries', 'errand'],    sentiment: 'neutral' },
  { category: 'ideas',   confidence: 0.89, tags: ['product', 'improvement', 'ux'],       sentiment: 'positive' },
  { category: 'work',    confidence: 0.87, tags: ['engineering', 'deployment', 'review'], sentiment: 'neutral' },
  { category: 'health',  confidence: 0.93, tags: ['appointment', 'health', 'reminder'],  sentiment: 'neutral' },
  { category: 'ideas',   confidence: 0.82, tags: ['research', 'productivity', 'learning'], sentiment: 'positive' },
  { category: 'family',  confidence: 0.96, tags: ['call', 'family', 'travel', 'holiday'], sentiment: 'positive' },
  { category: 'health',  confidence: 0.88, tags: ['ergonomics', 'posture', 'workspace'],  sentiment: 'neutral' },
  { category: 'work',    confidence: 0.90, tags: ['writing', 'retrospective', 'learnings'], sentiment: 'neutral' },
  { category: 'work',    confidence: 0.92, tags: ['code-review', 'pull-request', 'team'], sentiment: 'neutral' },
];

let categorizationIndex = 0;

/**
 * Returns a random integer between min and max (inclusive).
 */
function randomBetween(min, max) {
  return Math.floor(Math.random() * (max - min + 1)) + min;
}

/**
 * Reads and parses the JSON request body.
 */
function readBody(req) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    req.on('data', (chunk) => chunks.push(chunk));
    req.on('end',  () => {
      try {
        resolve(JSON.parse(Buffer.concat(chunks).toString('utf8')));
      } catch (_) {
        resolve(null);
      }
    });
    req.on('error', reject);
  });
}

const server = http.createServer(async (req, res) => {
  if (req.method === 'POST' && req.url === '/v1/messages') {
    // Read the body so connections don't hang (we discard the actual content
    // since the mock returns a deterministic result regardless of input)
    await readBody(req);

    const delayMs = randomBetween(MIN_DELAY, MAX_DELAY);

    setTimeout(() => {
      const result = MOCK_CATEGORIZATIONS[categorizationIndex % MOCK_CATEGORIZATIONS.length];
      categorizationIndex++;

      // The ThoughtFlow categorization service parses `content[0].text` as JSON,
      // so the mock must embed the categorization inside the content text field.
      const categorizationJson = JSON.stringify({
        category:   result.category,
        confidence: result.confidence,
        tags:       result.tags,
        sentiment:  result.sentiment,
      });

      const body = JSON.stringify({
        id:           `msg_mock_${Date.now()}`,
        type:         'message',
        role:         'assistant',
        model:        'claude-3-haiku-20240307',
        stop_reason:  'end_turn',
        stop_sequence: null,
        usage: {
          input_tokens:  85,
          output_tokens: 32,
        },
        content: [
          {
            type: 'text',
            text: categorizationJson,
          },
        ],
      });

      res.writeHead(200, {
        'Content-Type': 'application/json',
        'Content-Length': Buffer.byteLength(body),
        'X-Mock-Delay-Ms': String(delayMs),
      });
      res.end(body);

      process.stdout.write(
        `[claude-mock] POST /v1/messages → 200 (${delayMs}ms delay, category: ${result.category})\n`,
      );
    }, delayMs);

  } else {
    // Drain body on 404 paths to prevent socket hangs
    await readBody(req);

    const body = JSON.stringify({
      type: 'error',
      error: { type: 'not_found_error', message: `Not found: ${req.method} ${req.url}` },
    });
    res.writeHead(404, { 'Content-Type': 'application/json' });
    res.end(body);
    process.stdout.write(`[claude-mock] ${req.method} ${req.url} → 404\n`);
  }
});

server.listen(PORT, '0.0.0.0', () => {
  process.stdout.write(
    `[claude-mock] Listening on port ${PORT}\n` +
    `[claude-mock] Simulated latency: ${MIN_DELAY}–${MAX_DELAY}ms\n` +
    `[claude-mock] Set CLAUDE_API_URL=http://localhost:${PORT}/v1/messages in the API env\n`,
  );
});

server.on('error', (err) => {
  process.stderr.write(`[claude-mock] Server error: ${err.message}\n`);
  process.exit(1);
});

// Graceful shutdown on SIGTERM/SIGINT
function shutdown(signal) {
  process.stdout.write(`\n[claude-mock] Received ${signal} — shutting down\n`);
  server.close(() => process.exit(0));
}
process.on('SIGTERM', () => shutdown('SIGTERM'));
process.on('SIGINT',  () => shutdown('SIGINT'));
