import { useEffect, useState } from 'react'
import { Check, Copy, X } from 'lucide-react'
import { invoke } from '@tauri-apps/api/core'
import { useStore } from '../store/store'

/** How to connect Claude Desktop or Claude Code to Roomy's MCP server (Mac app only). */
export function ConnectClaude() {
  const open = useStore((s) => s.connectOpen)
  const [paths, setPaths] = useState<{ server: string; bundle: string } | null>(null)
  const [copied, setCopied] = useState(false)
  const [status, setStatus] = useState<string | null>(null)
  useEffect(() => {
    if (open && !paths) invoke<{ server: string; bundle: string }>('mcp_paths').then(setPaths, () => setStatus("Couldn't find Roomy's Claude connection in this copy of the app."))
  }, [open, paths])
  if (!open) return null
  const close = () => useStore.getState().set({ connectOpen: false })
  const command = paths ? `claude mcp add --scope user roomy -- node "${paths.server}"` : ''
  return (
    <div className="modal-scrim" onClick={close}>
      <div className="modal connect" role="dialog" aria-label="Connect to Claude" onClick={(e) => e.stopPropagation()}>
        <header>
          <h2>Use Roomy with Claude</h2>
          <button className="icon-btn" onClick={close} aria-label="Close">
            <X size={16} />
          </button>
        </header>
        <p className="lede">Describe a home to Claude and watch it appear here, furnished. Claude can also change your plans, check them and look at them. Every change Claude makes can be undone with ⌘Z.</p>

        <section>
          <h3>Claude Desktop</h3>
          <button
            className="btn primary"
            onClick={async () => {
              setStatus(null)
              try {
                await invoke('install_in_claude_desktop')
                setStatus('In Claude, click Install to add Roomy.')
              } catch (e) {
                setStatus(String(e))
              }
            }}
          >
            Install in Claude Desktop
          </button>
        </section>

        <section>
          <h3>Claude Code</h3>
          <p className="fine">Run this once in Terminal (it needs Node.js):</p>
          <div className="command">
            <code>{command || '…'}</code>
            <button
              className="icon-btn"
              aria-label="Copy the command"
              title="Copy"
              disabled={!command}
              onClick={async () => {
                try {
                  await navigator.clipboard.writeText(command)
                  setCopied(true)
                  setTimeout(() => setCopied(false), 1600)
                } catch {
                  setStatus('Select the command and copy it with ⌘C.')
                }
              }}
            >
              {copied ? <Check size={15} /> : <Copy size={15} />}
            </button>
          </div>
        </section>

        {status && <p className="connect-status">{status}</p>}
        <p className="fine">Then try: “Design a 3-bedroom ranch with an open kitchen and a big deck in Roomy.”</p>
      </div>
    </div>
  )
}
