#!/bin/bash
set -euo pipefail

cd "$(dirname "$0")"

# Ensure Homebrew Node is found when double-clicked from Finder
export PATH="/opt/homebrew/bin:/usr/local/bin:$PATH"

if ! command -v node >/dev/null 2>&1; then
  echo "Node.js 22+ is required to host Veresi War."
  echo "Install it via Homebrew: brew install node@22"
  read -r -p "Press Return to close…"
  exit 1
fi

NODE_MAJOR=$(node -p "process.versions.node.split('.')[0]")
if [ "$NODE_MAJOR" -lt 22 ]; then
  echo "Node.js 22 or newer is required (found $(node -v))."
  read -r -p "Press Return to close…"
  exit 1
fi

echo "Starting Veresi War (local + same Wi-Fi)..."
echo ""

# Launch server, capture the printed URL to open in default browser, and stream output
LOG=$(mktemp)
cleanup() {
  rm -f "$LOG"
  if [ -n "${SERVER_PID:-}" ]; then
    kill "$SERVER_PID" 2>/dev/null || true
  fi
}
trap cleanup EXIT INT TERM

node server.mjs --lan >"$LOG" 2>&1 &
SERVER_PID=$!

URL=""
for _ in $(seq 1 40); do
  if ! kill -0 "$SERVER_PID" 2>/dev/null; then
    cat "$LOG"
    echo ""
    read -r -p "Server exited unexpectedly. Press Return to close…"
    exit 1
  fi
  URL=$(grep -m1 '^Veresi War' "$LOG" | awk '{print $NF}' || true)
  if [ -n "$URL" ]; then
    break
  fi
  sleep 0.1
done

cat "$LOG"

if [ -n "$URL" ]; then
  open "$URL" >/dev/null 2>&1 || true
fi

# Follow any future server output cleanly on macOS until Ctrl-C
tail -n 0 -f "$LOG" 2>/dev/null &
TAIL_PID=$!
wait "$SERVER_PID" || true
kill "$TAIL_PID" 2>/dev/null || true
