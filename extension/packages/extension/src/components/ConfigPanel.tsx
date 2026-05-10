import { CornerUpLeft, ExternalLink, Loader2, Wifi, WifiOff } from 'lucide-react'
import { useEffect, useState } from 'react'

import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'

interface ConfigPanelProps {
	config: unknown | null
	onClose: () => void
}

type ConnectionState = 'disconnected' | 'connecting' | 'connected'

export function ConfigPanel({ onClose }: ConfigPanelProps) {
	const [serverEndpoint, setServerEndpoint] = useState('ws://localhost:38401')
	const [savedEndpoint, setSavedEndpoint] = useState('')
	const [connectionState, setConnectionState] = useState<ConnectionState>('disconnected')
	const [saving, setSaving] = useState(false)

	// Load saved endpoint on mount
	useEffect(() => {
		chrome.storage.local.get('vortexServerEndpoint').then((result) => {
			if (result.vortexServerEndpoint) {
				setServerEndpoint(result.vortexServerEndpoint)
				setSavedEndpoint(result.vortexServerEndpoint)
			}
		})
	}, [])

	// Poll connection status from hub tab
	useEffect(() => {
		const check = () => {
			chrome.storage.local.get('vortexConnectionState').then((result) => {
				const state = result.vortexConnectionState as ConnectionState | undefined
				if (state === 'connected' || state === 'connecting') {
					setConnectionState(state)
				} else {
					setConnectionState('disconnected')
				}
			})
		}
		check()
		const poll = setInterval(check, 2000)
		return () => clearInterval(poll)
	}, [])

	const handleSave = async () => {
		setSaving(true)
		try {
			const endpoint = serverEndpoint.trim()
			await chrome.storage.local.set({ vortexServerEndpoint: endpoint })
			setSavedEndpoint(endpoint)
		} finally {
			setSaving(false)
		}
	}

	const handleOpenHub = async () => {
		// Save endpoint first
		const endpoint = serverEndpoint.trim()
		await chrome.storage.local.set({ vortexServerEndpoint: endpoint })
		setSavedEndpoint(endpoint)

		// Check if hub tab already exists
		const hubUrl = chrome.runtime.getURL('hub.html')
		const existing = await chrome.tabs.query({ url: `${hubUrl}*` })
		if (existing.length > 0 && existing[0].id) {
			await chrome.tabs.update(existing[0].id, { active: true })
			return
		}

		// Open hub tab -- it will read the endpoint from storage
		chrome.tabs.create({ url: `${hubUrl}`, pinned: true })
	}

	const stateColor = {
		connected: 'text-green-500',
		connecting: 'text-amber-500',
		disconnected: 'text-muted-foreground',
	}[connectionState]

	const StateIcon = connectionState === 'connected' ? Wifi : WifiOff

	const stateLabel = {
		connected: 'Connected to bridge',
		connecting: 'Connecting...',
		disconnected: 'Not connected',
	}[connectionState]

	return (
		<div className="flex flex-col gap-4 p-4 relative">
			<div className="flex items-center justify-between">
				<h2 className="text-base font-semibold">Settings</h2>
				<Button
					variant="ghost"
					size="icon-sm"
					onClick={onClose}
					className="absolute top-2 right-3 cursor-pointer"
					aria-label="Back"
				>
					<CornerUpLeft className="size-3.5" />
				</Button>
			</div>

			{/* Connection Status */}
			<div className="flex items-center gap-3 p-3 rounded-md border bg-muted/50">
				<StateIcon className={`size-5 ${stateColor}`} />
				<div className="flex flex-col">
					<span className="text-xs font-medium">{stateLabel}</span>
					<span className="text-[10px] text-muted-foreground">
						{connectionState === 'connected'
							? 'Hub tab is linked to the bridge server'
							: 'Open the hub tab to connect to the bridge'}
					</span>
				</div>
			</div>

			{/* Server Endpoint */}
			<div className="flex flex-col gap-1.5">
				<label htmlFor="server-endpoint" className="text-xs font-medium text-muted-foreground">
					Bridge Server Endpoint
				</label>
				<p className="text-[10px] text-muted-foreground mb-1">
					The WebSocket URL of the Hermes Bridge server. The hub tab connects to this endpoint.
				</p>
				<Input
					id="server-endpoint"
					placeholder="ws://localhost:38401"
					value={serverEndpoint}
					onChange={(e) => setServerEndpoint(e.target.value)}
					className="text-xs h-8 font-mono"
				/>
			</div>

			{/* Hub Tab Actions */}
			<div className="flex flex-col gap-2">
				<button
					type="button"
					onClick={handleOpenHub}
					className="flex items-center justify-between p-3 rounded-md border bg-muted/50 text-xs font-medium text-muted-foreground hover:text-foreground hover:border-foreground/20 transition-colors cursor-pointer"
				>
					{connectionState === 'connected' ? 'Hub tab is open (click to focus)' : 'Open Hub Tab'}
					<ExternalLink className="size-3" />
				</button>
			</div>

			{/* Save Button */}
			<div className="flex gap-2 mt-2">
				<Button variant="outline" onClick={onClose} className="flex-1 h-8 text-xs cursor-pointer">
					Close
				</Button>
				<Button
					onClick={handleSave}
					disabled={saving || serverEndpoint.trim() === savedEndpoint}
					className="flex-1 h-8 text-xs cursor-pointer"
				>
					{saving ? <Loader2 className="size-3 animate-spin" /> : 'Save'}
				</Button>
			</div>

			{/* Footer */}
			<div className="mt-4 pt-4 border-t border-border/50 text-[10px] text-muted-foreground">
				<span>
					Vortex Browser Control v{__VERSION__}
				</span>
			</div>
		</div>
	)
}
