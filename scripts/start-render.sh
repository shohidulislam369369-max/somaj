#!/usr/bin/env bash
set -euo pipefail

: "${CLOUD_SQL_CONNECTION_NAME:?CLOUD_SQL_CONNECTION_NAME is required}"
: "${GOOGLE_APPLICATION_CREDENTIALS:?GOOGLE_APPLICATION_CREDENTIALS is required}"

PROXY_BIN="/tmp/cloud-sql-proxy"
PROXY_VERSION="2.18.2"

if [ ! -x "$PROXY_BIN" ]; then
  echo "Downloading Cloud SQL Auth Proxy v${PROXY_VERSION}..."
  curl -fsSL "https://storage.googleapis.com/cloud-sql-connectors/cloud-sql-proxy/v${PROXY_VERSION}/cloud-sql-proxy.linux.amd64" -o "$PROXY_BIN"
  chmod 755 "$PROXY_BIN"
fi

echo "Starting Cloud SQL Auth Proxy for ${CLOUD_SQL_CONNECTION_NAME}..."
"$PROXY_BIN" --address 127.0.0.1 --port 5432 "$CLOUD_SQL_CONNECTION_NAME" &
PROXY_PID=$!

cleanup() {
  kill "$PROXY_PID" 2>/dev/null || true
}
trap cleanup EXIT INT TERM

for attempt in $(seq 1 30); do
  if (echo > /dev/tcp/127.0.0.1/5432) >/dev/null 2>&1; then
    echo "Cloud SQL Auth Proxy is accepting local connections."
    exec npm start
  fi
  if ! kill -0 "$PROXY_PID" 2>/dev/null; then
    echo "Cloud SQL Auth Proxy exited before becoming ready."
    wait "$PROXY_PID" || true
    exit 1
  fi
  sleep 1
done

echo "Cloud SQL Auth Proxy did not become ready within 30 seconds."
exit 1
