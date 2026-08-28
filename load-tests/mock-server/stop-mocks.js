#!/usr/bin/env node
/**
 * stop-mocks.js — Terminates the AI mock servers started by start-mocks.sh.
 *
 * Reads PIDs from /tmp/thoughtflow-mock-*.pid and sends SIGTERM.
 * Safe to run even if the mocks are not running.
 *
 * Usage:
 *   node load-tests/mock-server/stop-mocks.js
 */

'use strict';

const fs   = require('fs');
const path = require('path');

const PID_FILES = [
  '/tmp/thoughtflow-mock-whisper.pid',
  '/tmp/thoughtflow-mock-claude.pid',
];

for (const pidFile of PID_FILES) {
  if (!fs.existsSync(pidFile)) {
    process.stdout.write(`[stop-mocks] No PID file at ${pidFile} — skipping\n`);
    continue;
  }

  const pid = parseInt(fs.readFileSync(pidFile, 'utf8').trim());
  try {
    process.kill(pid, 'SIGTERM');
    process.stdout.write(`[stop-mocks] Sent SIGTERM to PID ${pid}\n`);
  } catch (err) {
    if (err.code === 'ESRCH') {
      process.stdout.write(`[stop-mocks] PID ${pid} not found (already stopped)\n`);
    } else {
      process.stderr.write(`[stop-mocks] Error stopping PID ${pid}: ${err.message}\n`);
    }
  }

  try {
    fs.unlinkSync(pidFile);
  } catch (_) {
    // ignore cleanup errors
  }
}
