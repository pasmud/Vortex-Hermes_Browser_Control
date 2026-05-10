#!/bin/bash
# start_tunnel.sh - Create SSH tunnel from local machine to Hermes container
#
# This allows the Page-Agent extension (running in local Chrome) to reach
# the bridge server (running inside the Hermes container).
#
# Direction: Local port forwarding (-L)
#   Local 38401 -> SSH -> Container 127.0.0.1:38401
#
# The extension connects to ws://localhost:38401, which is forwarded
# through the tunnel to the bridge server inside the container.
#
# Usage: SSH_HOST=myserver SSH_PORT=22 bash scripts/start_tunnel.sh

SSH_HOST="${SSH_HOST:-localhost}"
SSH_PORT="${SSH_PORT:-22}"
SSH_USER="${SSH_USER:-root}"
BRIDGE_PORT="${BRIDGE_PORT:-38401}"

echo "Starting SSH tunnel..."
echo "  Local localhost:${BRIDGE_PORT} -> ${SSH_USER}@${SSH_HOST}:${SSH_PORT} -> container localhost:${BRIDGE_PORT}"
echo ""

ssh -N \
    -L ${BRIDGE_PORT}:127.0.0.1:${BRIDGE_PORT} \
    -o StrictHostKeyChecking=no \
    -o UserKnownHostsFile=/dev/null \
    ${SSH_USER}@${SSH_HOST} -p ${SSH_PORT}

echo "Tunnel closed."
