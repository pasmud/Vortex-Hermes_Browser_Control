#!/bin/bash
# stop_tunnel.sh - Kill the SSH tunnel process
#
# Usage: bash scripts/stop_tunnel.sh

BRIDGE_PORT="${BRIDGE_PORT:-38401}"

# Find SSH tunnel process that forwards our port
PIDS=$(ps aux | grep "ssh.*-L.*${BRIDGE_PORT}" | grep -v grep | awk '{print $2}')

if [ -z "$PIDS" ]; then
    echo "No tunnel process found for port ${BRIDGE_PORT}."
    exit 0
fi

for PID in $PIDS; do
    echo "Killing tunnel process ${PID}..."
    kill $PID 2>/dev/null
done

echo "Tunnel stopped."
