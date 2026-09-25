import { PenLine, Sparkles } from 'lucide-react'
import { useStore } from '../../store/store'
import { sampleProject } from '../../store/sample'

export function EmptyState() {
  const st = useStore.getState()
  return (
    <div className="empty">
      <div className="empty-card">
        <div className="empty-art" aria-hidden>
          <svg width="120" height="84" viewBox="0 0 120 84">
            <rect x="6" y="6" width="62" height="44" rx="2" fill="var(--room-a)" stroke="var(--ink)" strokeWidth="3.5" />
            <rect x="68" y="6" width="46" height="72" rx="2" fill="var(--room-b)" stroke="var(--ink)" strokeWidth="3.5" />
            <rect x="6" y="50" width="62" height="28" rx="2" fill="var(--room-c)" stroke="var(--ink)" strokeWidth="3.5" />
            <path d="M68 30 v14" stroke="var(--room-b)" strokeWidth="5" />
            <path d="M68 30 h-12" stroke="var(--ink)" strokeWidth="1.6" />
            <path d="M56 30 a12 12 0 0 0 12 12" fill="none" stroke="var(--ink)" strokeWidth="1" strokeDasharray="2 2" />
          </svg>
        </div>
        <h1>Let's plan your home</h1>
        <p>Draw a room, or drag one in from the left. Rooms snap together and walls build themselves.</p>
        <div className="empty-actions">
          <button className="btn primary" onClick={() => st.setTool('room')}>
            <PenLine size={16} /> Draw a room
          </button>
          <button className="btn" onClick={() => st.replaceProject({ ...sampleProject() }, 'Opened the sample home — make it yours')}>
            <Sparkles size={16} /> Explore a sample home
          </button>
        </div>
      </div>
    </div>
  )
}
