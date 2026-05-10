# Hermes Browser Control Skill

Control a local Chrome browser through the Page-Agent extension via the Hermes Bridge.

## What This Does

You can control a Chrome browser running on the host machine in two modes:

**Mode 1: Task Mode** -- Send natural language tasks. The extension's built-in LLM executes them autonomously. You get back a result string.

**Mode 2: Direct Control Mode** -- You drive every action yourself. Read the page state, decide what to do, click elements, type text, take screenshots, run JavaScript. The extension is a dumb remote control -- you are the brain. This mode also supports screenshots (base64 PNG) so you can do vision-based page analysis.

Both modes work through the same bridge server. You choose per-request which mode to use.

## Architecture

```
You (Hermes) inside Docker container
    |
    | HTTP to http://127.0.0.1:38401/api/*
    |
    v
[Hermes Bridge Server]  (running in this container on port 38401)
    |
    | WebSocket (extension connects outbound through SSH tunnel)
    |
    v
[Page-Agent Extension Hub Tab] in Chrome on the host machine
    |
    | Controls browser tabs via Chrome extension APIs
    |
    v
[Browser Tabs] -- real Chrome, real pages
```

The bridge server is already running inside this container. The Page-Agent Chrome extension on the host machine connects to it via WebSocket through an SSH tunnel (`ssh -N -L 38401:127.0.0.1:38401`).

**Important:** You do NOT start the bridge server. It is already running. You just make HTTP calls to it.

## Prerequisites

Before using this skill, the following must be true (the user handles setup):

1. The Hermes Bridge server is running in this container (`node dist/index.js`)
2. An SSH tunnel is active on the host machine forwarding port 38401
3. The Page-Agent Chrome extension is installed in Chrome on the host machine
4. The extension's hub tab is open and connected (the hub tab URL includes `?ws=38401`)
5. An LLM API key is configured (either in the bridge's `.env` or in the extension settings)

If any of these are not set up, tell the user what's missing and point them to the setup instructions.

## Communication: HTTP REST API

All communication is plain HTTP. The bridge server listens at `http://127.0.0.1:38401`.

### Authentication

If `HERMES_AUTH_TOKEN` is set, include it in every request:

```
X-Auth-Token: <token>
```

If no token is set (dev mode), no header needed.

### Endpoints

#### Check Status: `GET /api/status`

Always call this first before executing tasks. It tells you whether the extension is connected and whether a task is already running.

**Request:**
```
GET http://127.0.0.1:38401/api/status
```

**Response (200):**
```json
{
  "id": "uuid",
  "type": "status",
  "connected": true,
  "busy": false
}
```

- `connected`: Whether the Page-Agent extension hub tab is connected via WebSocket. If `false`, no browser tasks can run.
- `busy`: Whether a task is currently executing. If `true`, wait or send stop first.

#### Execute Task: `POST /api/execute`

Send a natural language task to the browser. This call blocks until the task completes or times out. Tasks can take anywhere from a few seconds to a couple of minutes depending on complexity.

**Request:**
```
POST http://127.0.0.1:38401/api/execute
Content-Type: application/json

{
  "task": "Open https://example.com and tell me the page title",
  "timeout_ms": 120000
}
```

Fields:
- `task` (required, string): Natural language description of what to do. Be specific and clear.
- `timeout_ms` (optional, integer): Maximum time to wait in milliseconds. Default: 120000 (2 minutes). Complex multi-step tasks may need 180000 or more.
- `config` (optional, object): Override LLM config for this task. Usually not needed if configured in `.env`.

**Response on success (200):**
```json
{
  "id": "uuid",
  "type": "result",
  "success": true,
  "data": "The page title is: Example Domain"
}
```

**Response on failure (200 with success=false):**
```json
{
  "id": "uuid",
  "type": "result",
  "success": false,
  "data": "Could not find the element..."
}
```

**Response when not connected (503):**
```json
{
  "id": "uuid",
  "type": "error",
  "message": "Extension hub not connected. Is the Page-Agent extension running with hub tab open?"
}
```

**Response when already busy (409):**
```json
{
  "id": "uuid",
  "type": "error",
  "message": "Agent is already running a task. Send /api/stop first."
}
```

**Response on timeout (500):**
```json
{
  "id": "uuid",
  "type": "error",
  "message": "Task timed out after 120000ms"
}
```

#### Stop Task: `POST /api/stop`

Stop the currently running task immediately.

**Request:**
```
POST http://127.0.0.1:38401/api/stop
```

**Response (200):**
```json
{
  "id": "uuid",
  "type": "result",
  "success": true,
  "data": "Stop signal sent."
}
```

## How to Call from Code

### curl

```bash
# Check status
curl http://127.0.0.1:38401/api/status

# Execute a task
curl -X POST http://127.0.0.1:38401/api/execute \
  -H "Content-Type: application/json" \
  -H "X-Auth-Token: your-token" \
  -d '{"task": "Open https://example.com and tell me the page title"}'

# Stop a running task
curl -X POST http://127.0.0.1:38401/api/stop \
  -H "X-Auth-Token: your-token"
```

### Node.js fetch

```javascript
const BRIDGE = "http://127.0.0.1:38401";
const TOKEN = process.env.HERMES_AUTH_TOKEN || "";

const headers = {
  "Content-Type": "application/json",
  ...(TOKEN && { "X-Auth-Token": TOKEN }),
};

// Check status
const status = await fetch(`${BRIDGE}/api/status`, { headers }).then(r => r.json());
if (!status.connected) throw new Error("Browser extension not connected");

// Execute task
const result = await fetch(`${BRIDGE}/api/execute`, {
  method: "POST",
  headers,
  body: JSON.stringify({ task: "Open https://example.com and extract the page title" }),
}).then(r => r.json());

if (result.type === "result" && result.success) {
  console.log("Browser returned:", result.data);
}
```

### Python requests

```python
import requests

BRIDGE = "http://127.0.0.1:38401"
TOKEN = os.environ.get("HERMES_AUTH_TOKEN", "")
headers = {"Content-Type": "application/json"}
if TOKEN:
    headers["X-Auth-Token"] = TOKEN

# Check status
status = requests.get(f"{BRIDGE}/api/status", headers=headers).json()
if not status["connected"]:
    raise Exception("Browser extension not connected")

# Execute task
result = requests.post(f"{BRIDGE}/api/execute", headers=headers, json={
    "task": "Open https://example.com and extract the page title",
    "timeout_ms": 120000,
}).json()
```

## Writing Effective Task Descriptions

The Page-Agent extension uses an LLM to interpret your task and control the browser. The quality of your task description directly affects the quality of the result.

### Good task descriptions

```
Open https://news.ycombinator.com and find the top 5 story titles and their point counts. Return the results as a list.
```

```
Go to https://example.com/login. Type "user@example.com" into the email field and "password123" into the password field. Click the "Sign In" button. Wait for the page to load, then tell me the page title.
```

```
Navigate to https://google.com. Search for "weather sydney". Wait for results to load. Tell me what the weather summary says.
```

### Bad task descriptions

```
check the website                          -- too vague, which website? what to check?
```

```
Do everything on the dashboard             -- ambiguous, will guess what "everything" means
```

### Guidelines

- **State the URL explicitly** when you want a specific page opened.
- **Break complex tasks into steps** within the description. The agent handles multi-step tasks well.
- **Specify what data to extract** at the end. Without this, the agent may navigate correctly but not return useful data.
- **One task per call.** If you need to do two independent things, make two sequential calls.
- **Be specific about elements** when you know them ("click the blue 'Submit' button in the top right").
- **Mention what to return.** End with something like "Tell me the page title" or "Return the text content of the results section."
- **Account for page load times.** The agent handles waits automatically, but if you know a page is slow, mention it.

## Multi-Step Workflows

For workflows that require multiple independent browser actions, make sequential calls:

```
Step 1: Execute "Open https://site.com/search?q=topic and extract the first 3 result titles"
Step 2: Execute "Open https://site.com/details and extract the contact email"
```

Each call opens the page fresh in the current tab state. The agent can also navigate between pages within a single task.

## Error Handling

When calling `/api/execute`, handle these cases:

| HTTP Status | Meaning | What to do |
|-------------|---------|------------|
| 200 + `success: true` | Task completed, data in `data` field | Use the data |
| 200 + `success: false` | Task ran but failed | Check `data` for error info, try rephrasing the task |
| 401 | Auth token missing or wrong | Check `HERMES_AUTH_TOKEN` config |
| 409 | Already running a task | Call `/api/stop` first, then retry |
| 500 | Internal error or timeout | Check error message, increase `timeout_ms` |
| 503 | Extension not connected | Tell user to open the hub tab in Chrome |

---

## Direct Control Mode

In this mode, YOU are the agent. You send individual actions, observe results, and decide what to do next. The extension does NOT use its own LLM. This gives you full control and supports vision (screenshots).

### How It Works

```
1. Get page state  →  see interactive elements with [index] numbers
2. Decide what to do
3. Send action     →  click, type, scroll, etc.
4. Repeat
```

### Endpoints

#### Execute Action: `POST /api/action`

Send a single browser action. Returns immediately with the result.

**Request:**
```json
{
  "action": "get_browser_state",
  "args": []
}
```

- `action` (required): The action name (see list below).
- `args` (optional): Action-specific arguments.

**Response:**
```json
{
  "id": "uuid",
  "type": "action_result",
  "success": true,
  "data": { ... }
}
```

#### Capture Screenshot: `GET /api/screenshot`

Capture a screenshot of the current tab as a base64 PNG data URI.

**Response:**
```json
{
  "id": "uuid",
  "type": "screenshot",
  "success": true,
  "data": "data:image/png;base64,iVBORw0KGgo..."
}
```

The `data` field is a full data URI. Strip the `data:image/png;base64,` prefix to get raw base64 bytes. You can pass this to a vision model to understand what's on the page.

### Available Actions

#### Page State Actions

| Action | Args | Returns | Description |
|--------|------|---------|-------------|
| `get_browser_state` | `[]` | `{ url, title, header, content, footer }` | Full page state. `content` has indexed interactive elements like `[33]<button>Submit</button>`. This is the main "observe" action. |
| `update_tree` | `[]` | `void` | Refresh the DOM tree without returning full state. |

#### Element Interaction Actions

All element actions use the **index number** from `get_browser_state` output.

| Action | Args | Returns | Description |
|--------|------|---------|-------------|
| `click_element` | `[index]` | `{ success, message }` | Click element by index. Waits 1s for navigation. |
| `input_text` | `[index, text]` | `{ success, message }` | Type text into element (input, textarea). Clears existing text first. |
| `select_option` | `[index, optionText]` | `{ success, message }` | Select dropdown option by visible text. |
| `execute_javascript` | `[script]` | `{ success, message }` | Run arbitrary JS. Result returned in message. |

#### Scroll Actions

| Action | Args | Returns | Description |
|--------|------|---------|-------------|
| `scroll` | `[{ down, numPages, pixels?, index? }]` | `{ success, message }` | Scroll vertically. `down`: boolean, `numPages`: number of viewport heights. |
| `scroll_horizontally` | `[{ right, pixels, index? }]` | `{ success, message }` | Scroll horizontally. `right`: boolean. |

#### Tab Control Actions

| Action | Args | Returns | Description |
|--------|------|---------|-------------|
| `open_new_tab` | `[url]` | `{ success, tabId }` | Open a new tab and switch to it. |
| `switch_to_tab` | `[tabId]` | `{ success }` | Switch to an existing tab by ID. |
| `close_tab` | `[tabId]` | `{ success }` | Close a tab. Cannot close the initial tab. |
| `get_active_tab` | `[]` | `{ tab: { id, url, title, ... } }` | Get info about the active tab. |

#### Screenshot Action

| Action | Args | Returns | Description |
|--------|------|---------|-------------|
| `screenshot` | `[]` | `{ success, data }` | Capture visible viewport as base64 PNG data URI. |

### Typical Direct Control Loop

```
# 1. Open a page
POST /api/action { "action": "open_new_tab", "args": ["https://example.com"] }

# 2. Observe the page
POST /api/action { "action": "get_browser_state", "args": [] }
# Returns: content has "[5]<input type='text' name='q'>\n[6]<button>Search</button>"

# 3. (Optional) Take a screenshot for vision analysis
GET /api/screenshot
# Returns base64 PNG -- feed to your vision model

# 4. Act based on observation
POST /api/action { "action": "input_text", "args": [5, "hello world"] }
POST /api/action { "action": "click_element", "args": [6] }

# 5. Observe result
POST /api/action { "action": "get_browser_state", "args": [] }

# 6. Extract data using JavaScript
POST /api/action { "action": "execute_javascript", "args": ["return document.title"] }
```

### curl Examples for Direct Control

```bash
# Get page state
curl -s -X POST http://127.0.0.1:38401/api/action \
  -H "Content-Type: application/json" \
  -d '{"action": "get_browser_state", "args": []}'

# Click element at index 5
curl -s -X POST http://127.0.0.1:38401/api/action \
  -H "Content-Type: application/json" \
  -d '{"action": "click_element", "args": [5]}'

# Type text into element at index 3
curl -s -X POST http://127.0.0.1:38401/api/action \
  -H "Content-Type: application/json" \
  -d '{"action": "input_text", "args": [3, "search query"]}'

# Open new tab
curl -s -X POST http://127.0.0.1:38401/api/action \
  -H "Content-Type: application/json" \
  -d '{"action": "open_new_tab", "args": ["https://example.com"]}'

# Take screenshot (base64 PNG)
curl -s http://127.0.0.1:38401/api/screenshot

# Run JavaScript
curl -s -X POST http://127.0.0.1:38401/api/action \
  -H "Content-Type: application/json" \
  -d '{"action": "execute_javascript", "args": ["return document.querySelectorAll(\"a\").length"]}'
```

### Important Notes for Direct Control

- **Always call `get_browser_state` first** to get the indexed elements. You cannot click index 5 until you know what's at index 5.
- **After navigation (clicking links, opening tabs)**, call `get_browser_state` again. Element indexes change when the page changes.
- **Screenshots capture the active tab**. If the hub tab is focused, you'll see the hub tab. Make sure the target tab is active.
- **`input_text` clears the field first**, then types. It does not append.
- **`execute_javascript` runs in the page context**. Use `return` to get a value back. The script is wrapped in an async function, so you can use `await`.
- **Actions are fast** (typically < 1 second). You can loop quickly.
- **No LLM involved**. You decide every action. The extension is just a remote control.

## What the Agent Can and Cannot Do

### Can do
- Navigate to any public URL
- Click buttons, links, and interactive elements
- Type text into input fields and textareas
- Read and extract text content from pages
- Scroll pages
- Switch between browser tabs (multi-tab support)
- Fill and submit forms
- Handle multi-step workflows within a single task
- Extract structured data (tables, lists, etc.)

### Cannot do
- Handle CAPTCHAs or browser-level authentication dialogs
- Interact with browser chrome (address bar, dev tools, settings)
- Upload files from the local filesystem
- Handle browser-native dialogs (alert, confirm, prompt) -- these may block the agent
- Bypass same-origin restrictions or access cross-origin frame content

## HTTP Status Codes

| Code | Meaning |
|------|---------|
| 200 | Success (check `success` field for task outcome) |
| 400 | Bad request (missing `task` field) |
| 401 | Unauthorized (wrong auth token) |
| 404 | Unknown endpoint |
| 409 | Conflict (task already running) |
| 500 | Internal error or task timeout |
| 503 | Service unavailable (extension not connected) |

## Protocol Details

The bridge uses the same WebSocket protocol as the upstream `@page-agent/mcp` package. You do not interact with WebSocket directly -- the bridge translates your HTTP calls into the WebSocket protocol.

For reference, the wire protocol between bridge and extension:

**Bridge to Extension:**
- `{ "type": "execute", "task": "...", "config": {...} }` -- start a task
- `{ "type": "stop" }` -- stop current task

**Extension to Bridge:**
- `{ "type": "ready" }` -- hub connected and ready
- `{ "type": "result", "success": true/false, "data": "..." }` -- task result
- `{ "type": "error", "message": "..." }` -- task error

The extension runs a full AI agent (PageAgentCore with MultiPageAgent) that iteratively:
1. Reads the current browser state (DOM, interactive elements, visible text)
2. Decides the next action using an LLM
3. Executes the action (click, type, navigate, scroll, extract)
4. Repeats until the task is complete or max steps reached

Only one task can run at a time. Tasks are serialized.

## Configuration Reference

These are set in the bridge server's `.env` file (not by you at call time, but useful to know):

| Variable | Default | Purpose |
|----------|---------|---------|
| `BRIDGE_PORT` | 38401 | HTTP + WebSocket port |
| `BRIDGE_HOST` | 127.0.0.1 | Bind address |
| `HERMES_AUTH_TOKEN` | (empty) | API auth token |
| `LLM_BASE_URL` | (empty) | LLM API base URL (e.g. https://api.openai.com/v1) |
| `LLM_API_KEY` | (empty) | LLM API key |
| `LLM_MODEL_NAME` | (empty) | LLM model name |
| `TASK_TIMEOUT_MS` | 120000 | Default task timeout |
| `LOG_LEVEL` | info | debug, info, warn, error |
| `VERBOSE_WS_LOGGING` | false | Log all WebSocket messages |

The `config` field in execute requests can override LLM settings per-task:
```json
{
  "task": "...",
  "config": {
    "baseURL": "https://api.openai.com/v1",
    "apiKey": "sk-...",
    "model": "gpt-4o"
  }
}
```

Supported config fields: `baseURL`, `model`, `apiKey`, `temperature`, `maxSteps`, `systemInstruction`.

## Troubleshooting Checklist

When things don't work, check in this order:

1. **Call `/api/status`** -- Is `connected: true`? If not, the extension hub tab is not open or the SSH tunnel is down.

2. **SSH tunnel alive?** -- On the host machine, check the tunnel process is running.

3. **Hub tab open?** -- In Chrome, look for a pinned tab with "Page Agent Hub" title. The URL should contain `?ws=38401`. It should show "Connected" status.

4. **Extension installed?** -- Chrome Web Store link: https://chromewebstore.google.com/detail/page-agent-ext/akldabonmimlicnjlflnapfeklbfemhj

5. **LLM configured?** -- The extension needs an LLM API key. Set it in the extension's side panel settings, or pass it via the bridge's `.env` file.

6. **Task timeout?** -- Increase `timeout_ms` for complex tasks. Some pages load slowly.

7. **Task failing?** -- Rephrase the task description. Be more specific about what to do and what to return.

## Security Notes

- The bridge binds to `127.0.0.1` only -- not reachable from outside the container.
- The only network path from outside is the SSH tunnel.
- The extension prompts the user for approval before accepting commands (unless "Allow all hub connections" is checked).
- Auth token is required on all API calls when configured.
- Task data (page content, form data) passes through the bridge in plaintext within the container.
