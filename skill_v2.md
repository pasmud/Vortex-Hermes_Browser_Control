# Vortex Browser Control Skill

Control a local Chrome browser through the Vortex Browser Control extension via the Hermes Bridge. You are the brain -- the extension is a dumb remote control that executes your commands.

## Architecture

```
You (Hermes) inside Docker container
    |
    | HTTP to http://127.0.0.1:38401/api/*
    |
    v
[Hermes Bridge Server]  (port 38401, already running)
    |
    | WebSocket (extension connects outbound through SSH tunnel)
    |
    v
[Vortex Extension Hub Tab] in Chrome on the host
    |
    | Chrome extension APIs
    |
    v
[Browser Tabs] -- real Chrome, real pages
```

The bridge is already running. You do NOT start it. You make HTTP calls.

## Prerequisites

Before using this skill, verify the connection:

```
curl http://127.0.0.1:38401/api/status
```

If `connected: false`, tell the user: "Open the Vortex extension hub tab in Chrome (click the extension icon -> Settings -> Open Hub Tab) and ensure the SSH tunnel is active."

If `connected: true`, proceed.

## Authentication

If `HERMES_AUTH_TOKEN` is configured, include this header in every request:

```
X-Auth-Token: <token>
```

If no token is set (dev mode), no header needed.

## API Reference

### Check Status: `GET /api/status`

Always call this first.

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

- `connected`: Extension hub tab is connected via WebSocket. If `false`, no actions will work.
- `busy`: A task is currently executing. If `true`, wait or send stop first.

---

### Execute Direct Action: `POST /api/action`

This is the primary endpoint. You send discrete actions, get results back. This is the ONLY mode -- you drive every step yourself.

**Request:**
```
POST http://127.0.0.1:38401/api/action
Content-Type: application/json

{
  "action": "<action_name>",
  "args": [<arg1>, <arg2>, ...]
}
```

- `action` (required, string): The action to execute. See full list below.
- `args` (optional, array): Positional arguments for the action. Each action has a specific signature.

**Response on success (200):**
```json
{
  "id": "uuid",
  "type": "action_result",
  "success": true,
  "data": { ... }
}
```

**Response on failure (200 with success=false):**
```json
{
  "id": "uuid",
  "type": "action_result",
  "success": false,
  "data": { "success": false, "error": "error description" }
}
```

**Response when not connected (503):**
```json
{
  "id": "uuid",
  "type": "error",
  "message": "Extension hub not connected."
}
```

**Timeout:** 30 seconds per action. Complex page actions may need retries.

---

### Capture Screenshot: `GET /api/screenshot`

Shortcut for `POST /api/action { "action": "screenshot" }`. Captures the current active tab viewport.

**Request:**
```
GET http://127.0.0.1:38401/api/screenshot
```

**Response (200):**
```json
{
  "id": "uuid",
  "type": "screenshot",
  "success": true,
  "data": "data:image/png;base64,iVBOR..."
}
```

The `data` field is a base64-encoded PNG data URI. Decode the base64 portion to get the image.

---

### Stop Task: `POST /api/stop`

Stop the currently running task.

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

## Supported Actions

Actions are grouped into three categories: **Tab Control**, **Page Control**, and **Screenshot**.

### Tab Control Actions

These operate on browser tabs. No content script needed -- they work through Chrome's tab API.

| Action | Args | Returns | Description |
|---|---|---|---|
| `get_active_tab` | none | `{ success, tab: { id, url, title, ... } }` | Get the currently active tab. Always call this first to establish which tab you're working with. |
| `open_new_tab` | `[url]` | `{ success, tabId }` | Open a new tab with the given URL. Tab opens in background. Call `switch_to_tab` with the returned `tabId` to make it active. |
| `switch_to_tab` | `[tabId]` | `{ success, tab }` | Switch to a specific tab by its ID. Makes the tab active in its window. |
| `close_tab` | `[tabId]` | `{ success }` | Close a tab by its ID. |
| `get_window_tabs` | `[windowId]` | `{ success, tabs: [...] }` | List all tabs in a window. Pass `windowId` from a tab object. |

### Page Control Actions

These operate on the DOM of the current tab. The tab must be a real web page (not `chrome://`, `chrome-extension://`, or `about:` pages). Content scripts are required -- they auto-inject on all `http://` and `https://` pages.

| Action | Args | Returns | Description |
|---|---|---|---|
| `get_browser_state` | none | `{ url, title, header, content, footer }` | **Primary observation action.** Returns the full page state: URL, title, viewport info, interactive element tree (simplified HTML with element indices), and scroll position. Call this after every navigation or significant action to see what's on the page. |
| `click_element` | `[index]` | `{ success, message }` | Click an element by its index number. Index comes from `get_browser_state` content. After clicking, wait ~1 second for page transitions, then call `get_browser_state` again. |
| `input_text` | `[index, text]` | `{ success, message }` | Type text into an input field by element index. Clears existing text first. Index comes from `get_browser_state` content. |
| `select_option` | `[index, optionText]` | `{ success, message }` | Select an option in a dropdown by element index and option text. |
| `scroll` | `[{ down, numPages, pixels?, index? }]` | `{ success, message }` | Scroll vertically. `down` (boolean): direction. `numPages` (number): how many viewport heights. `pixels` (optional): exact pixel count. `index` (optional): scroll a specific element instead of the page. |
| `scroll_horizontally` | `[{ right, pixels, index? }]` | `{ success, message }` | Scroll horizontally. `right` (boolean): direction. `pixels` (number): distance. `index` (optional): scroll a specific element. |
| `execute_javascript` | `[script]` | `{ success, message }` | Execute arbitrary JavaScript on the page. The script runs inside an `async` function, so `await` works. The return value is included in the message. Use with caution. |
| `update_tree` | none | `{ success }` | Force-refresh the DOM element tree. Usually not needed -- `get_browser_state` does this automatically. |
| `clean_up_highlights` | none | `{ success }` | Remove visual highlights from the page. Purely cosmetic. |

### Screenshot

| Action | Args | Returns | Description |
|---|---|---|---|
| `screenshot` | none | `{ success, data: "data:image/png;base64,..." }` | Capture the visible viewport of the current tab as a PNG. Returns a base64 data URI. Use for visual analysis when the DOM state isn't enough. |

## How to Use the `get_browser_state` Output

This is the most important action. Here's how to read the response:

```
data: {
  url: "https://example.com/",
  title: "Example Domain",
  header: "Current Page: [Example Domain](https://example.com/)\n
           Page info: 887x718px viewport, 887x718px total page size, 0.0 pages above, 0.0 pages below, 1.0 total pages, at 0% of page\n
           Interactive elements from top layer of the current page inside the viewport:\n
           [Start of page]",
  content: "<p>This domain is for use in illustrative examples...</p>
            <a href='https://www.iana.org/domains/example'>More information...</a>
            [0] <a href='https://www.iana.org/domains/example'>More information...</a>",
  footer: "[End of page]"
}
```

Key parts:
- `url` and `title`: Current page identity.
- `header`: Viewport dimensions, total page size, scroll position, how much content is above/below.
- `content`: Simplified HTML of interactive elements. Each element has an **index number** in brackets (e.g., `[0]`, `[1]`). Use these indices for `click_element`, `input_text`, `select_option`.
- `footer`: Scroll hints. `... 300 pixels below ...` means there's more content to scroll to.

## Typical Workflow

```
1. GET /api/status          -- Verify connected
2. get_browser_state        -- Read the current page
3. Analyze the page content -- Decide what to do
4. Execute action           -- click_element, input_text, etc.
5. get_browser_state        -- See what changed
6. Repeat 3-5               -- Until task is done
```

For navigating to a new page:

```
1. open_new_tab             -- ["https://target-site.com"]
2. switch_to_tab            -- [tabId from step 1]
3. Wait ~2 seconds          -- Let the page load
4. get_browser_state        -- Read the loaded page
5. Proceed with actions
```

## Common Patterns

### Fill and submit a search form
```
get_browser_state           -> find the search input index (e.g., [3]) and submit button (e.g., [4])
input_text                  -> [3, "search query"]
click_element               -> [4]
get_browser_state           -> read results
```

### Scroll through a long page
```
get_browser_state           -> check footer: "... 1500 pixels below (3.2 pages)"
scroll                      -> [{ "down": true, "numPages": 1 }]
get_browser_state           -> read next section, check footer again
```

### Take a screenshot for visual analysis
```
GET /api/screenshot         -> base64 PNG data URI
```

### Run custom JavaScript
```
execute_javascript          -> ["document.querySelectorAll('.item').length"]
```

## Error Handling

| Error | Cause | Fix |
|---|---|---|
| `Extension hub not connected.` | Hub tab not open or tunnel down | Tell user to open hub tab and check SSH tunnel |
| `Could not establish connection. Receiving end does not exist.` | Background service worker was idle | Retry the action. The first request wakes the worker; subsequent ones work. If persistent, tell user to reload the extension. |
| `No active tab found` | No browser tab with a web page | Tell user to open a web page first |
| `Operation not allowed on this page` | Current tab is `chrome://` or restricted | Navigate to a real web page with `open_new_tab` |
| `Action timed out after 30000ms` | Page unresponsive or heavy | Retry. For slow pages, try `get_browser_state` first to check the page loaded. |
| `image readback failed` | Screenshot on non-focused window | Call `switch_to_tab` first to bring the target to foreground, then retry screenshot. |

## Constraints

- One action at a time. The bridge serializes requests.
- Page actions only work on `http://` and `https://` pages. Not on `chrome://`, `chrome-extension://`, `about:`, or `edge://`.
- Screenshot captures the visible viewport only. Not the full page. Scroll and screenshot multiple times if you need full-page coverage.
- Element indices change after page navigation or DOM updates. Always call `get_browser_state` after navigation before using indices.
- The extension hub tab must remain open in Chrome. Closing it disconnects the bridge.
