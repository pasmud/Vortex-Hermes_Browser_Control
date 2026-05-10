/**
 * Hub WebSocket Protocol
 *
 * Hub connects as WS client to `ws://localhost:{port}`.
 * All messages are JSON. One task at a time.
 *
 * Inbound (Caller → Hub):
 *   { type: "execute", task: string, config?: object }
 *   { type: "stop" }
 *   { type: "execute_action", action: string, args?: any[] }
 *
 * Outbound (Hub → Caller):
 *   { type: "ready" }
 *   { type: "result", success: boolean, data: string }
 *   { type: "error", message: string }
 *   { type: "action_result", success: boolean, data?: any, error?: string }
 */
import type { ExecutionResult } from '@page-agent/core'
import { useEffect, useRef, useState } from 'react'

import type { ExtConfig } from '@/agent/useAgent'

// --- Protocol types ---

interface ExecuteMessage {
	type: 'execute'
	task: string
	config?: Record<string, unknown>
}

interface StopMessage {
	type: 'stop'
}

interface ExecuteActionMessage {
	type: 'execute_action'
	action: string
	args?: any[]
}

type InboundMessage = ExecuteMessage | StopMessage | ExecuteActionMessage

interface ReadyMessage {
	type: 'ready'
}

interface ResultMessage {
	type: 'result'
	success: boolean
	data: string
}

interface ErrorMessage {
	type: 'error'
	message: string
}

interface ActionResultMessage {
	type: 'action_result'
	success: boolean
	data?: any
	error?: string
}

type OutboundMessage = ReadyMessage | ResultMessage | ErrorMessage | ActionResultMessage

export type HubWsState = 'connecting' | 'connected' | 'disconnected'

// --- HubWs class ---

export interface HubWsHandlers {
	onExecute: (
		task: string,
		config?: Record<string, unknown>
	) => Promise<{ success: boolean; data: string }>
	onStop: () => void
	onAction: (
		action: string,
		args: any[]
	) => Promise<{ success: boolean; data?: any; error?: string }>
}

/**
 * Framework-agnostic WebSocket client for Hub.
 * Connects to an external WS server, receives tasks, dispatches to handlers,
 * and sends results back. No React, no DOM.
 */
export class HubWs {
	#ws: WebSocket | null = null
	#state: HubWsState = 'disconnected'
	#busy = false
	#approved = false
	#handlers: HubWsHandlers
	#endpoint: string
	#onStateChange: (state: HubWsState) => void
	#reconnectTimer: ReturnType<typeof setTimeout> | null = null
	#reconnectAttempts = 0
	#disposed = false

	constructor(endpoint: string, handlers: HubWsHandlers, onStateChange: (state: HubWsState) => void) {
		this.#endpoint = endpoint
		this.#handlers = handlers
		this.#onStateChange = onStateChange
	}

	get state() {
		return this.#state
	}

	get busy() {
		return this.#busy
	}

	connect() {
		if (this.#ws) return
		this.#disposed = false
		this.#setState('connecting')

		const ws = new WebSocket(this.#endpoint)
		this.#ws = ws

		ws.addEventListener('open', () => {
			this.#reconnectAttempts = 0
			this.#setState('connected')
			this.#send({ type: 'ready' })
		})

		ws.addEventListener('close', () => {
			this.#ws = null
			this.#busy = false
			this.#approved = false
			this.#setState('disconnected')
			this.#scheduleReconnect()
		})

		ws.addEventListener('error', () => {
			// error is followed by close, reconnection handled there
		})

		ws.addEventListener('message', (event) => {
			this.#handleMessage(event.data as string)
		})
	}

	disconnect() {
		this.#disposed = true
		if (this.#reconnectTimer) {
			clearTimeout(this.#reconnectTimer)
			this.#reconnectTimer = null
		}
		this.#ws?.close()
		this.#ws = null
		this.#busy = false
		this.#approved = false
		this.#setState('disconnected')
	}

	#scheduleReconnect() {
		if (this.#disposed) return
		if (this.#reconnectTimer) return

		const delay = Math.min(1000 * Math.pow(2, this.#reconnectAttempts), 30000)
		this.#reconnectAttempts++

		this.#reconnectTimer = setTimeout(() => {
			this.#reconnectTimer = null
			if (!this.#disposed) {
				this.connect()
			}
		}, delay)
	}

	#setState(state: HubWsState) {
		if (this.#state === state) return
		this.#state = state
		this.#onStateChange(state)
	}

	#send(msg: OutboundMessage) {
		if (this.#ws?.readyState === WebSocket.OPEN) {
			this.#ws.send(JSON.stringify(msg))
		}
	}

	async #handleMessage(raw: string) {
		let msg: InboundMessage
		try {
			msg = JSON.parse(raw)
		} catch {
			return
		}

		if (!(await this.#checkApproval())) {
			this.#send({ type: 'error', message: 'User denied the connection request.' })
			return
		}

		switch (msg.type) {
			case 'execute':
				this.#handleExecute(msg)
				break
			case 'execute_action':
				this.#handleAction(msg)
				break
			case 'stop':
				this.#handlers.onStop()
				break
		}
	}

	async #checkApproval(): Promise<boolean> {
		if (this.#approved) return true

		const { allowAllHubConnection } = await chrome.storage.local.get('allowAllHubConnection')
		if (allowAllHubConnection === true) {
			this.#approved = true
			return true
		}

		const ok = window.confirm(
			'An external application is requesting to control your browser via Page Agent Ext.\nAllow this session?'
		)
		if (ok) this.#approved = true
		return ok
	}

	async #handleExecute(msg: ExecuteMessage) {
		if (this.#busy) {
			this.#send({ type: 'error', message: 'Hub is busy with another task' })
			return
		}

		this.#busy = true
		try {
			const result = await this.#handlers.onExecute(msg.task, msg.config)
			this.#send({ type: 'result', success: result.success, data: result.data })
		} catch (err) {
			this.#send({ type: 'error', message: err instanceof Error ? err.message : String(err) })
		} finally {
			this.#busy = false
		}
	}

	async #handleAction(msg: ExecuteActionMessage) {
		try {
			const result = await this.#handlers.onAction(msg.action, msg.args || [])
			this.#send({ type: 'action_result', success: result.success, data: result.data, error: result.error })
		} catch (err) {
			this.#send({
				type: 'action_result',
				success: false,
				error: err instanceof Error ? err.message : String(err),
			})
		}
	}
}

// --- React hook ---

/**
 * React hook that bridges HubWs to the agent's execute/stop/configure.
 * Handles the config-before-execute dance internally.
 */
export function useHubWs(
	execute: (task: string) => Promise<ExecutionResult>,
	stop: () => void,
	configure: (config: ExtConfig) => Promise<void>,
	config: ExtConfig | null
): { wsState: HubWsState } {
	const wsParam = new URLSearchParams(location.search).get('ws')
	const [wsState, setWsState] = useState<HubWsState>(() => (wsParam ? 'connecting' : 'disconnected'))
	const hubWsRef = useRef<HubWs | null>(null)
	const currentTabIdRef = useRef<number | null>(null)

	const latestRef = useRef({ execute, stop, configure, config })
	useEffect(() => {
		latestRef.current = { execute, stop, configure, config }
	})

	useEffect(() => {
		// Resolve endpoint: ?ws= param (port only) or saved vortexServerEndpoint (full URL)
		const resolveEndpoint = async (): Promise<string | null> => {
			if (wsParam) {
				return `ws://localhost:${wsParam}`
			}
			const result = await chrome.storage.local.get('vortexServerEndpoint')
			const saved = result.vortexServerEndpoint as string | undefined
			if (saved && saved.trim()) {
				return saved.trim()
			}
			return null
		}

		let hubWs: HubWs | null = null

		resolveEndpoint().then((endpoint) => {
			if (!endpoint) return

			hubWs = new HubWs(
				endpoint,
				{
					onExecute: async (task, incomingConfig) => {
						const { execute, configure, config } = latestRef.current
						if (incomingConfig) {
							await configure({ ...config, ...incomingConfig } as ExtConfig)
						}
						const result = await execute(task)
						return { success: result.success, data: result.data }
					},
					onStop: () => latestRef.current.stop(),
					onAction: async (action, args) => {
						return handleDirectAction(action, args, currentTabIdRef)
					},
				},
				setWsState
			)

			hubWs.connect()
			hubWsRef.current = hubWs
		})

		// Keep background service worker alive via persistent port (MV3)
		const workerPort = chrome.runtime.connect({ name: 'tab-events' })

		return () => {
			hubWs?.disconnect()
			hubWsRef.current = null
			workerPort.disconnect()
		}
	}, [wsParam])

	return { wsState }
}

// --- Direct action dispatcher ---

const TAB_ACTIONS = new Set(['open_new_tab', 'switch_to_tab', 'close_tab', 'get_active_tab', 'get_window_tabs'])
const PAGE_ACTIONS = new Set([
	'get_browser_state', 'update_tree', 'clean_up_highlights',
	'click_element', 'input_text', 'select_option',
	'scroll', 'scroll_horizontally', 'execute_javascript',
])

async function handleDirectAction(
	action: string,
	args: any[],
	currentTabIdRef: React.MutableRefObject<number | null>,
): Promise<{ success: boolean; data?: any; error?: string }> {
	try {
		// Screenshot: capture visible tab viewport as base64 PNG
		if (action === 'screenshot') {
			const tabId = currentTabIdRef.current
			if (tabId) {
				const tab = await chrome.tabs.get(tabId)
				await chrome.windows.update(tab.windowId, { focused: true })
				await chrome.tabs.update(tabId, { active: true })
				await new Promise((r) => setTimeout(r, 300))
				const dataUrl = await chrome.tabs.captureVisibleTab(tab.windowId, { format: 'png' })
				return { success: true, data: dataUrl }
			}
			// fallback: capture whatever is visible
			const dataUrl = await chrome.tabs.captureVisibleTab(undefined, { format: 'png' })
			return { success: true, data: dataUrl }
		}

		// Tab control actions
		if (TAB_ACTIONS.has(action)) {
			const payload: Record<string, any> = {}
			if (action === 'open_new_tab' && args[0]) payload.url = args[0]
			else if (action === 'switch_to_tab') payload.tabId = args[0]
			else if (action === 'close_tab') payload.tabId = args[0]
			else if (action === 'get_window_tabs') payload.windowId = args[0]

			const result = await chrome.runtime.sendMessage({ type: 'TAB_CONTROL', action, payload })

			// Track current tab
			if (action === 'open_new_tab' && result?.tabId) {
				currentTabIdRef.current = result.tabId
			} else if (action === 'switch_to_tab' && args[0]) {
				currentTabIdRef.current = args[0]
				chrome.tabs.update(args[0], { active: true }).catch(() => {})
			} else if (action === 'get_active_tab' && result?.tab?.id) {
				currentTabIdRef.current = result.tab.id
			}

			return { success: result?.success ?? !!result?.tab, data: result }
		}

		// Page control actions
		if (PAGE_ACTIONS.has(action)) {
			// Resolve current tab if not tracked yet
			if (!currentTabIdRef.current) {
				const result = await chrome.runtime.sendMessage({ type: 'TAB_CONTROL', action: 'get_active_tab' })
				if (result?.tab?.id) {
					currentTabIdRef.current = result.tab.id
				} else {
					return { success: false, error: 'No active tab found' }
				}
			}

			// Activate visual feedback (mask + cursor) in content script
			await setAgentActive(currentTabIdRef.current, true)

			const result = await chrome.runtime.sendMessage({
				type: 'PAGE_CONTROL',
				action,
				targetTabId: currentTabIdRef.current,
				payload: args,
			})

			// Keep mask visible briefly after action for user to see the result
			// Only deactivate for non-visual actions
			if (action === 'get_browser_state' || action === 'update_tree') {
				await setAgentActive(currentTabIdRef.current, false)
			} else {
				// Brief linger so user sees the click/input animation
				await new Promise((r) => setTimeout(r, 800))
				await setAgentActive(currentTabIdRef.current, false)
			}

			return { success: result?.success ?? true, data: result }
		}

		return { success: false, error: `Unknown action: ${action}` }
	} catch (err) {
		return { success: false, error: err instanceof Error ? err.message : String(err) }
	}
}

/** Set storage flags that the content script polls to show/hide the visual mask + cursor */
async function setAgentActive(tabId: number | null, active: boolean): Promise<void> {
	if (active && tabId) {
		await chrome.storage.local.set({
			isAgentRunning: true,
			agentHeartbeat: Date.now(),
			currentTabId: tabId,
		})
	} else {
		await chrome.storage.local.set({
			isAgentRunning: false,
			currentTabId: null,
		})
	}
}
