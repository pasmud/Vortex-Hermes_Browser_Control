# PowerShell version of start_tunnel.sh for Windows
# Usage: powershell -File scripts/start_tunnel.ps1

$SSH_HOST = if ($env:SSH_HOST) { $env:SSH_HOST } else { "localhost" }
$SSH_PORT = if ($env:SSH_PORT) { $env:SSH_PORT } else { "6262" }
$SSH_USER = if ($env:SSH_USER) { $env:SSH_USER } else { "root" }
$BRIDGE_PORT = if ($env:BRIDGE_PORT) { $env:BRIDGE_PORT } else { "38401" }

Write-Host "Starting SSH tunnel..."
Write-Host "  Local localhost:${BRIDGE_PORT} -> ${SSH_USER}@${SSH_HOST}:${SSH_PORT} -> container localhost:${BRIDGE_PORT}"
Write-Host ""

ssh -N `
    -L "${BRIDGE_PORT}:127.0.0.1:${BRIDGE_PORT}" `
    -o StrictHostKeyChecking=no `
    -o UserKnownHostsFile=/dev/null `
    ${SSH_USER}@${SSH_HOST} -p ${SSH_PORT}

Write-Host "Tunnel closed."
