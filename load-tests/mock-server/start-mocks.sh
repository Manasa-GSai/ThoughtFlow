#!/usr/bin/env bash
# start-mocks.sh — Starts both AI mock servers in the background.
#
# Usage:
#   ./load-tests/mock-server/start-mocks.sh
#   ./load-tests/mock-server/start-mocks.sh --foreground  # blocks, useful in CI
#
# The PIDs are written to /tmp/thoughtflow-mock-*.pid so stop-mocks.sh can
# terminate them cleanly after the load test run.
#
# Environment overrides:
#   WHISPER_MOCK_PORT   (default: 8081)
#   CLAUDE_MOCK_PORT    (default: 8082)

set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
WHISPER_PID_FILE="/tmp/thoughtflow-mock-whisper.pid"
CLAUDE_PID_FILE="/tmp/thoughtflow-mock-claude.pid"
FOREGROUND="${1:-}"

start_mock() {
  local name="$1"
  local script="$2"
  local pid_file="$3"

  if [[ -f "$pid_file" ]]; then
    local existing_pid
    existing_pid=$(cat "$pid_file")
    if kill -0 "$existing_pid" 2>/dev/null; then
      echo "[start-mocks] $name is already running (PID $existing_pid)"
      return 0
    fi
  fi

  node "$script" &
  local pid=$!
  echo "$pid" > "$pid_file"
  echo "[start-mocks] Started $name (PID $pid)"
}

if [[ "$FOREGROUND" == "--foreground" ]]; then
  # Run both in foreground — useful for CI where we want the job to block
  echo "[start-mocks] Running mock servers in foreground (Ctrl+C to stop)"
  node "${SCRIPT_DIR}/whisper-mock.js" &
  WHISPER_PID=$!
  node "${SCRIPT_DIR}/claude-mock.js" &
  CLAUDE_PID=$!

  # Wait for both — if either exits, kill the other
  trap "kill $WHISPER_PID $CLAUDE_PID 2>/dev/null; exit 0" SIGTERM SIGINT
  wait $WHISPER_PID $CLAUDE_PID
else
  start_mock "whisper-mock" "${SCRIPT_DIR}/whisper-mock.js" "$WHISPER_PID_FILE"
  start_mock "claude-mock"  "${SCRIPT_DIR}/claude-mock.js"  "$CLAUDE_PID_FILE"

  echo ""
  echo "[start-mocks] Mock servers started. Configure the API with:"
  echo "  WHISPER_API_URL=http://localhost:${WHISPER_MOCK_PORT:-8081}/v1/audio/transcriptions"
  echo "  CLAUDE_API_URL=http://localhost:${CLAUDE_MOCK_PORT:-8082}/v1/messages"
  echo "  OPENAI_API_KEY=mock-key-not-validated"
  echo "  ANTHROPIC_API_KEY=mock-key-not-validated"
  echo ""
  echo "[start-mocks] To stop: ./load-tests/mock-server/stop-mocks.sh"
fi
