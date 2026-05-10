# Hermes Bridge

Bridge server that allows Hermes (running in a Docker container) to control the local Chrome browser through the [Page-Agent](https://github.com/alibaba/page-agent) extension.

## Architecture

```
Hermes (Docker container, SSH on localhost:6262)
    |
    | HTTP (internal localhost:38401/api/*)
    v
[Hermes Bridge Server]  <-- inside container, listens on 127.0.0.1:38401
    |
    | WebSocket (extension connects outbound)
    v                                     SSH tunnel (-L 38401:127.0.0.1:38401)
Page-Agent extension hub tab             forwards local :38401 to container :38401
    |
    v
Browser tabs (controlled by Page-Agent)
```

**Network flow:**

1. Bridge server runs inside the Hermes container, listening on `127.0.0.1:38401`.
2. SSH tunnel on the local machine forwards `localhost:38401` to the container's `127.0.0.1:38401`.
3. The Page-Agent Chrome extension hub tab connects to `ws://localhost:38401` (forwarded through tunnel).
4. Hermes calls the bridge's HTTP API internally at `http://127.0.0.1:38401/api/execute`.

**No extension modification required.** The bridge speaks the same WebSocket protocol as the upstream `@page-agent/mcp` server.

## Setup

### Prerequisites

- Node.js >= 20 (inside the Hermes container)
- [Page-Agent extension](https://chromewebstore.google.com/detail/page-agent-ext/akldabonmimlicnjlflnapfeklbfemhj) installed in Chrome
- SSH access to the Hermes container (localhost:6262)
- An LLM API key (OpenAI-compatible) for the Page-Agent to use

### 1. Build the bridge

```bash
cd hermes-bridge
npm install
npm run build
```

### 2. Copy into the container

```bash
scp -P 6262 -r . root@localhost:/opt/hermes-bridge/
```

Or mount the directory. Password is `toor` by default.

### 3. Configure

```bash
cp .env.example .env
```

Edit `.env` and set at minimum:

```
HERMES_AUTH_TOKEN=your-secret-token
LLM_BASE_URL=https://api.openai.com/v1
LLM_API_KEY=sk-...
LLM_MODEL_NAME=gpt-4o
```

### 4. Start the bridge (inside the container)

```bash
ssh root@localhost -p 6262  # password: toor
cd /opt/hermes-bridge
node dist/index.js
```

You should see:

```
[INFO]  HTTP + WS listening on http://127.0.0.1:38401
[INFO]  Hermes API: http://127.0.0.1:38401/api/execute
[INFO]  Waiting for extension hub connection...
```

### 5. Start the SSH tunnel (on the local machine)

```bash
# Linux/macOS:
bash scripts/start_tunnel.sh

# Windows PowerShell:
powershell -File scripts/start_tunnel.ps1

# Or manually:
ssh -N -L 38401:127.0.0.1:38401 root@localhost -p 6262
```

This forwards local `localhost:38401` to the container's `127.0.0.1:38401`.

### 6. Open the launcher page

Open `http://localhost:38401` in Chrome. This triggers the Page-Agent extension to open its hub tab, which connects to the bridge via WebSocket.

**Alternative (manual):** Open the extension's side panel, go to settings, and configure the hub to connect. Or directly open:

```
chrome-extension://akldabonmimlicnjlflnapfeklbfemhj/hub.html?ws=38401
```

You should see in the bridge logs:

```
[INFO]  Extension hub connected
[INFO]  Extension ready
```

### 7. Test

From another terminal (on the local machine, through the tunnel):

```bash
# Check status
node dist/test-client.js status

# Execute a task
node dist/test-client.js execute "Open https://example.com and tell me the page title"
```

From inside the Hermes container:

```bash
# Check status
curl http://127.0.0.1:38401/api/status

# Execute a task
curl -X POST http://127.0.0.1:38401/api/execute \
  -H "Content-Type: application/json" \
  -H "X-Auth-Token: your-secret-token" \
  -d '{"task": "Open https://example.com and tell me the page title"}'
```

## API Reference

All endpoints require the `X-Auth-Token` header when `HERMES_AUTH_TOKEN` is set.

### `GET /api/status`

Returns bridge and extension status.

```json
{
  "id": "uuid",
  "type": "status",
  "connected": true,
  "busy": false
}
```

### `POST /api/execute`

Execute a browser task. Blocks until the task completes or times out.

**Request:**

```json
{
  "task": "Open https://example.com and extract the page title",
  "timeout_ms": 120000,
  "config": {
    "baseURL": "https://api.openai.com/v1",
    "apiKey": "sk-...",
    "model": "gpt-4o"
  }
}
```

- `task` (required): Natural language task description.
- `timeout_ms` (optional): Timeout in ms. Default: 120000.
- `config` (optional): LLM config override. If not provided, uses env vars.

**Response:**

```json
{
  "id": "uuid",
  "type": "result",
  "success": true,
  "data": "The page title is: Example Domain"
}
```

### `POST /api/stop`

Stop the currently running task.

```json
{
  "id": "uuid",
  "type": "result",
  "success": true,
  "data": "Stop signal sent."
}
```

## Environment Variables

| Variable | Default | Description |
|----------|---------|-------------|
| `BRIDGE_PORT` | `38401` | HTTP + WebSocket port |
| `BRIDGE_HOST` | `127.0.0.1` | Bind address |
| `HERMES_AUTH_TOKEN` | (empty) | Auth token for API. Empty = no auth (dev only) |
| `LLM_BASE_URL` | (empty) | LLM API base URL |
| `LLM_API_KEY` | (empty) | LLM API key |
| `LLM_MODEL_NAME` | (empty) | LLM model name |
| `TASK_TIMEOUT_MS` | `120000` | Default task timeout |
| `LOG_LEVEL` | `info` | Log level: debug, info, warn, error |
| `VERBOSE_WS_LOGGING` | `false` | Log all WebSocket messages |

## SSH Tunnel Direction Explained

We use **local port forwarding** (`-L`):

```
ssh -N -L 38401:127.0.0.1:38401 root@localhost -p 6262
```

Why this direction:

- The bridge server runs **inside** the container (so Hermes can reach it on localhost).
- The extension runs in **local** Chrome and needs to connect to the bridge.
- `-L 38401:127.0.0.1:38401` means: "on the local machine, listen on 38401, and forward connections through SSH to the container's 127.0.0.1:38401."
- The extension connects to `ws://localhost:38401` on the local machine, which gets tunneled to the container.

## WebSocket Protocol

The bridge uses the same protocol as `@page-agent/mcp`, so the extension works unmodified.

**Bridge → Extension:**

| Message | Fields | Description |
|---------|--------|-------------|
| `execute` | `task`, `config?` | Execute a browser task |
| `stop` | — | Stop current task |

**Extension → Bridge:**

| Message | Fields | Description |
|---------|--------|-------------|
| `ready` | — | Hub connected and ready |
| `result` | `success`, `data` | Task completed |
| `error` | `message` | Task failed |

## Security Considerations

- **Bridge binds to 127.0.0.1 only** by default. Not exposed to the network.
- **Auth token required** for API calls when `HERMES_AUTH_TOKEN` is set.
- **SSH tunnel** is the only network path. No public ports opened.
- **Extension approval:** The hub tab prompts the user before accepting commands from the bridge. Set "Allow all hub connections" in the extension to skip prompts.
- **LLM API keys** are stored in the container's `.env` file. Protect accordingly.
- **Task data** flows through the bridge. Enable `VERBOSE_WS_LOGGING` only for debugging.

## Project Structure

```
hermes-bridge/
  src/
    index.ts              # Main entry point
    config.ts             # Configuration loader
    logger.ts             # Logging utility
    launcher.html         # Launcher page (triggers extension)
    protocol/
      types.ts            # Wire protocol types
    transport/
      hub-bridge.ts       # WebSocket server for extension
    api/
      hermes-api.ts       # HTTP REST API for Hermes
    test-client.ts        # CLI test client
  scripts/
    start_tunnel.sh       # Start SSH tunnel (Linux/macOS)
    start_tunnel.ps1      # Start SSH tunnel (Windows)
    stop_tunnel.sh        # Stop SSH tunnel
  .env.example            # Configuration template
```

## Troubleshooting

**Extension not connecting:**
- Check the SSH tunnel is running: `curl http://localhost:38401/api/status`
- Check the extension hub tab is open: `chrome-extension://akldabonmimlicnjlflnapfeklbfemhj/hub.html?ws=38401`
- Check bridge logs for connection events

**"Hub not connected" error:**
- The extension hub tab must be open and showing "Connected" status
- The `?ws=38401` parameter must be in the hub tab URL

**Task timeout:**
- Increase `TASK_TIMEOUT_MS` in `.env`
- Complex tasks may need more time

**LLM errors:**
- Verify `LLM_BASE_URL`, `LLM_API_KEY`, `LLM_MODEL_NAME` are correct
- The LLM config can also be set in the extension's side panel
