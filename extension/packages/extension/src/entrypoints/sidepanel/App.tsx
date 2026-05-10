import { Plug, PlugZap, Settings, Unplug, Zap } from 'lucide-react'
import { useEffect, useState } from 'react'

import { ConfigPanel } from '@/components/ConfigPanel'
import { Logo } from '@/components/misc'
import { Button } from '@/components/ui/button'

type View = { name: 'status' } | { name: 'config' }

interface LastAction {
	action: string
	args?: Record<string, unknown>
	timestamp: number
}

export default function App() {
	const [view, setView] = useState<View>({ name: 'status' })
	const [connected, setConnected] = useState(false)
	const [serverEndpoint, setServerEndpoint] = useState('')
	const [lastAction, setLastAction] = useState<LastAction | null>(null)

	// Load saved endpoint
	useEffect(() => {
		chrome.storage.local.get('vortexServerEndpoint').then((result) => {
			if (result.vortexServerEndpoint) {
				setServerEndpoint(result.vortexServerEndpoint)
			}
		})
	}, [])

	// Poll connection state from hub via storage
	useEffect(() => {
		const check = () => {
			chrome.storage.local.get('vortexConnectionState').then((result) => {
				setConnected(result.vortexConnectionState === 'connected')
			})
		}
		check()
		const poll = setInterval(check, 2000)
		return () => clearInterval(poll)
	}, [])

	// Listen for action results from background script
	useEffect(() => {
		const handler = (message: { type: string; action?: string; args?: Record<string, unknown> }) => {
			if (message.type === 'action_executed' && message.action) {
				setLastAction({
					action: message.action,
					args: message.args,
					timestamp: Date.now(),
				})
			}
		}

		chrome.runtime.onMessage.addListener(handler)
		return () => chrome.runtime.onMessage.removeListener(handler)
	}, [])

	if (view.name === 'config') {
		return (
			<ConfigPanel
				config={null}
				onClose={() => setView({ name: 'status' })}
			/>
		)
	}

	const ConnIcon = connected ? PlugZap : Unplug
	const connLabel = connected ? 'Connected to Hermes' : 'Not connected'
	const connColor = connected ? 'text-green-500' : 'text-muted-foreground'

	return (
		<div className="flex flex-col h-screen bg-background">
			{/* Header */}
			<header className="flex items-center justify-between border-b px-3 py-2">
				<div className="flex items-center gap-2">
					<Logo className="size-5" />
					<span className="text-sm font-medium">Vortex Browser Control</span>
				</div>
				<Button
					variant="ghost"
					size="icon-sm"
					onClick={() => setView({ name: 'config' })}
					className="cursor-pointer"
					aria-label="Settings"
					title="Settings"
				>
					<Settings className="size-3.5" />
				</Button>
			</header>

			{/* Status area */}
			<main className="flex-1 flex flex-col items-center justify-center gap-4 px-6">
				{/* Connection indicator */}
				<div className="flex flex-col items-center gap-3">
					<div className={`p-3 rounded-full bg-muted/50 ${connected ? 'ring-2 ring-green-500/30' : ''}`}>
						<ConnIcon className={`size-8 ${connColor}`} />
					</div>
					<div className="text-center">
						<p className={`text-sm font-medium ${connColor}`}>{connLabel}</p>
						{serverEndpoint && (
							<p className="text-[11px] text-muted-foreground mt-1 font-mono">{serverEndpoint}</p>
						)}
					</div>
				</div>

				{connected && (
					<div className="flex items-center gap-1.5 text-xs text-muted-foreground mt-1">
						<Zap className="size-3 text-amber-500" />
						<span>Ready for commands</span>
					</div>
				)}
			</main>

			{/* Last action */}
			{lastAction && (
				<div className="border-t px-3 py-2 bg-muted/30">
					<div className="text-[10px] text-muted-foreground uppercase tracking-wide">Last action</div>
					<div className="text-xs font-medium mt-0.5">{lastAction.action}</div>
					<div className="text-[10px] text-muted-foreground mt-0.5">
						{new Date(lastAction.timestamp).toLocaleTimeString()}
					</div>
				</div>
			)}

			{/* Footer */}
			<div className="border-t px-3 py-2 text-[10px] text-muted-foreground/60 flex items-center justify-between">
				<span className="font-mono">v{__VERSION__}</span>
				<span>Controlled by Hermes</span>
			</div>
		</div>
	)
}
