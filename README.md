# Vortex Browser Control

A Chrome/Edge extension + bridge server that lets an AI agent (or any automation harness) remotely control your local browser. The agent sees the page, clicks elements, fills forms, scrolls, takes screenshots, and executes JavaScript -- all through a simple HTTP API. You watch it happen in real time with visible cursor movements and click animations.

## How It Works

```
Your AI Agent (Hermes, OpenCode, or any harness)
    |
    | HTTP REST API (localhost:38401)
    |
    v
[Bridge Server]  <-- runs alongside your agent
    |
    | WebSocket (extension connects outbound)
    |
    v
[Vortex Extension] in Chrome/Edge on your machine
    |
    | Chrome Extension APIs
    |
    v
[Your Browser] -- real tabs, real pages, real interactions
```

The bridge server exposes a REST API. Your agent calls it. The bridge relays commands to the browser extension over WebSocket. The extension executes them using Chrome's extension APIs and DOM manipulation. Results come back the same way.

**No LLM runs in the extension.** Your agent is the brain. The extension is a remote control.

## Use Cases

- **AI-powered web automation** -- Let your agent fill forms, click buttons, navigate sites, extract data while you watch.
- **Browser testing from a container** -- Your agent runs in Docker. The browser runs on your host. No need for headless Chrome or Selenium.
- **Remote browser control** -- Control a browser on another machine via SSH tunnel. No public ports required.
- **Visual web scraping** -- Take screenshots and analyze them. Read DOM state. Handle JavaScript-rendered pages that static scrapers can't.
- **Assistive browsing** -- Let an AI agent help users navigate complex websites by driving the browser for them.

## Quick Start

### Prerequisites

- Node.js >= 22
- Chrome or Edge browser
- An AI agent or harness that can make HTTP requests

### 1. Build the Bridge Server

```bash
cd bridge
npm install
npm run build
```

### 2. Build the Extension

```bash
cd extension
npm install
npm run build:ext
```

The built extension is at `packages/extension/.output/chrome-mv3/`.

### 3. Load the Extension

1. Open `chrome://extensions` (or `edge://extensions`)
2. Enable **Developer mode** (top right)
3. Click **Load unpacked**
4. Select the `packages/extension/.output/chrome-mv3/` directory

### 4. Start the Bridge Server

```bash
cd bridge
node dist/index.js
```

You should see:

```
[INFO]  HTTP + WS listening on http://127.0.0.1:38401
[INFO]  Waiting for extension hub connection...
```

### 5. Connect the Extension

1. Click the Vortex Browser Control icon in your browser toolbar
2. Go to **Settings** (gear icon)
3. Enter `ws://localhost:38401` as the server endpoint
4. Click **Save**, then click **Open Hub Tab**

The hub tab connects automatically. From now on, it reconnects on every browser startup.

### 6. Test It

```bash
# Check connection
curl http://localhost:38401/api/status

# Open a tab
curl -X POST http://localhost:38401/api/action \
  -H "Content-Type: application/json" \
  -d '{"action":"open_new_tab","args":["https://example.com"]}'

# Read the page
curl -X POST http://localhost:38401/api/action \
  -H "Content-Type: application/json" \
  -d '{"action":"get_browser_state"}'

# Take a screenshot
curl http://localhost:38401/api/screenshot
```

## API Reference

All endpoints are at `http://127.0.0.1:38401/api/`.

### `GET /api/status`

Returns connection status. Call this first.

```json
{ "type": "status", "connected": true, "busy": false }
```

### `POST /api/action`

Execute a single browser action. This is the primary endpoint.

```json
{ "action": "click_element", "args": [5] }
```

**Response:**

```json
{ "type": "action_result", "success": true, "data": { ... } }
```

### `GET /api/screenshot`

Capture a screenshot of the active tab as base64 PNG.

### `POST /api/stop`

Stop the current running task.

### Supported Actions

**Tab Control:**

| Action | Args | Description |
|---|---|---|
| `get_active_tab` | none | Get the active tab (id, url, title) |
| `open_new_tab` | `[url]` | Open a URL in a new tab |
| `switch_to_tab` | `[tabId]` | Switch to a tab by ID |
| `close_tab` | `[tabId]` | Close a tab |
| `get_window_tabs` | `[windowId]` | List all tabs in a window |

**Page Control:**

| Action | Args | Description |
|---|---|---|
| `get_browser_state` | none | Full page state: URL, title, interactive elements with index numbers, scroll position |
| `click_element` | `[index]` | Click element by index (from browser state) |
| `input_text` | `[index, text]` | Type text into element by index |
| `select_option` | `[index, optionText]` | Select dropdown option |
| `scroll` | `[{down, numPages, pixels?}]` | Scroll vertically |
| `scroll_horizontally` | `[{right, pixels}]` | Scroll horizontally |
| `execute_javascript` | `[script]` | Run JavaScript on the page |

**Capture:**

| Action | Args | Description |
|---|---|---|
| `screenshot` | none | PNG screenshot of active tab viewport |

### Authentication

Set `HERMES_AUTH_TOKEN` in the bridge `.env` to require an auth header:

```
X-Auth-Token: your-secret-token
```

Without it, the API is open (fine for localhost-only access).

## Running Behind a Firewall (SSH Tunnel)

If the bridge server runs on a remote machine and its port cannot be exposed to the network, use SSH local port forwarding:

```bash
ssh -N -L 38401:127.0.0.1:38401 user@your-server
```

This forwards your local `localhost:38401` to the remote server's `127.0.0.1:38401` through the SSH connection. The extension connects to `ws://localhost:38401` as if the bridge were local. No public ports opened. No network exposure.

**Direction explained:**
- Bridge binds to `127.0.0.1:38401` on the server (not reachable from outside)
- SSH tunnel makes `localhost:38401` on your machine point to the server's `38401`
- Extension on your machine connects through the tunnel
- Your agent on the server calls the bridge directly on localhost

## Visual Feedback

When the agent executes page actions (click, input, scroll), you see:

- A cursor that moves to the target element
- Click ripple animations
- A glow overlay while the agent is active
- Element index labels on the page

This works the same way the original Page-Agent extension provides visual feedback -- through the SimulatorMask and animated cursor in the content script.

## Auto-Connect

Once you set the server endpoint in the extension settings:

- The hub tab opens automatically when Chrome starts
- The WebSocket reconnects automatically if the connection drops (with exponential backoff)
- No manual intervention needed after initial setup

## Configuration

### Bridge Server (.env)

| Variable | Default | Description |
|---|---|---|
| `BRIDGE_PORT` | `38401` | HTTP + WebSocket port |
| `BRIDGE_HOST` | `127.0.0.1` | Bind address |
| `HERMES_AUTH_TOKEN` | (empty) | API auth token. Empty = no auth |
| `TASK_TIMEOUT_MS` | `120000` | Default task timeout |
| `LOG_LEVEL` | `info` | Log level: debug, info, warn, error |

### Extension Settings

- **Server Endpoint**: WebSocket URL (e.g. `ws://localhost:38401`)
- **Connection Status**: Shows live connection state

## Agent Skill File

A ready-to-use skill file for your AI agent is at `skill_v2.md`. It contains the full API reference, action signatures, typical workflows, error handling guide, and constraints. Give it to your agent so it knows how to use the bridge.

## Project Structure

```
bridge/              # Bridge server (Node.js + TypeScript)
  src/
    index.ts            # Entry point
    config.ts           # Configuration
    api/
      hermes-api.ts     # REST API endpoints
    transport/
      hub-bridge.ts     # WebSocket hub
    protocol/
      types.ts          # Wire protocol types
    launcher.html       # Launcher page
  scripts/             # SSH tunnel scripts
  .env.example         # Config template

extension/           # Browser extension (based on Page-Agent, MIT licensed)
  packages/
    extension/          # Chrome/Edge extension source
      src/
        entrypoints/      # Background, content script, hub, sidepanel
        components/       # React UI components
        agent/            # Page controller, tab controller
    page-controller/    # DOM manipulation library
    core/               # Shared types and utilities
    llms/               # LLM integration types
    ui/                 # Shared UI components
```

## Credits

The browser extension is based on [Page-Agent](https://github.com/alibaba/page-agent) by Alibaba Group, licensed under MIT. Vortex Browser Control modifies it for direct remote control via a bridge server, removing the built-in LLM agent in favor of external control.

## License

MIT
