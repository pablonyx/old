#!/usr/bin/env bash
set -euo pipefail

echo "Network debug info:"
ip addr

echo "Checking backend connectivity:"
if [ -z "${CONTROL_WS:-}" ]; then
  echo "CONTROL_WS not set – running in fully headless mode; skipping connectivity check."
else
  HOST_PART=$(echo "$CONTROL_WS" | sed -E 's|^wss?://?/?||' | sed 's|/.*||')

  HOST_NAME=$(echo $HOST_PART | cut -d: -f1)
  PORT=$(echo $HOST_PART | cut -d: -f2)
  echo "Pinging $HOST_NAME:$PORT"
  if ! ping -c 3 $HOST_NAME; then
    echo "Ping failed (host may be unreachable), continuing startup anyway..."
  fi

  # Only add hosts entry if on Linux and the host.docker.internal resolution fails
  if [ "$HOST_NAME" = "host.docker.internal" ]; then
    # Check if host.docker.internal already resolves (as it would on Mac/Windows)
    if ! ping -c 1 -W 1 host.docker.internal > /dev/null 2>&1; then
      echo "host.docker.internal not resolvable, adding to /etc/hosts for Linux compatibility..."
      # For Linux containers, use the gateway IP
      HOST_IP=$(ip route show | grep default | cut -d" " -f 3)
      if [ -n "$HOST_IP" ]; then
        echo "$HOST_IP host.docker.internal" >> /etc/hosts
        echo "Added $HOST_IP as host.docker.internal"
      else
        echo "Could not determine host IP"
      fi
    else
      echo "host.docker.internal already resolvable, skipping /etc/hosts modification"
    fi
  fi
fi

# ─── 1. start local static server for rrweb ────────────────────────────────
nohup npx http-server /app/static -p 8080 --silent --cors &>/dev/null &
echo "Static server for rrweb started on port 8080"

# ─── 2. launch Chrome ─────────────────────────────────────────────────────
echo "Starting Chrome with remote debugging port..."

# Detect which browser is available
BROWSER_CMD=""
if command -v google-chrome-stable &> /dev/null; then
    BROWSER_CMD="google-chrome-stable"
    echo "Using google-chrome-stable"
elif command -v google-chrome &> /dev/null; then
    BROWSER_CMD="google-chrome"
    echo "Using google-chrome"
elif command -v chromium-browser &> /dev/null; then
    BROWSER_CMD="chromium-browser"
    echo "Using chromium-browser"
elif command -v chromium &> /dev/null; then
    BROWSER_CMD="chromium"
    echo "Using chromium"
else
    echo "ERROR: No Chrome/Chromium found!"
    echo "Available commands:"
    ls -la /usr/bin/ | grep -E "(chrome|chromium)" || echo "No chrome/chromium commands found"
    exit 1
fi

echo "Browser version:"
$BROWSER_CMD --version

# Option to use newer headless mode: --headless=new
$BROWSER_CMD \
  --remote-debugging-address=0.0.0.0 \
  --remote-debugging-port=9222 \
  --user-data-dir=/tmp/chrome-profile \
  --no-first-run --no-default-browser-check \
  --disable-dev-shm-usage \
  --headless=chrome \
  --disable-gpu \
  ${RUN_TIMEOUT:+--timeout=$RUN_TIMEOUT} \
  --no-sandbox \
  --disable-setuid-sandbox \
  ${CUSTOM_USER_AGENT:+--user-agent="$CUSTOM_USER_AGENT"} \
  --disable-blink-features=AutomationControlled \
  ${CUSTOM_CHROME_FLAGS:-} &

sleep 1  # give Chrome a heartbeat to start

# Wait for DevTools protocol to be ready
MAX_RETRIES=30
for ((i=0; i<$MAX_RETRIES; i++)); do
  if curl -s http://127.0.0.1:9222/json/version > /dev/null; then
    echo "Chrome DevTools endpoint is up!"
    break
  fi
  echo "Waiting for Chrome to expose DevTools (attempt $((i+1))/$MAX_RETRIES)..."
  sleep 1
  if [ $i -eq $((MAX_RETRIES-1)) ]; then
    echo "Chrome failed to start DevTools after $MAX_RETRIES seconds. Exiting."
    exit 1
  fi
done

echo "Starting Node.js agent..."
node --version
node agent.js
