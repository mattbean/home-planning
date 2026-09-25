import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { loadPlansFromDisk } from './lib/disk'
import './styles.css'

// In the Mac app the plan files load first: the store reads saved plans as
// soon as it's imported, so it (and everything using it) is imported after.
await loadPlansFromDisk()
const [{ default: App }, { ErrorBoundary }, { useStore }] = await Promise.all([
  import('./App'),
  import('./components/ErrorBoundary'),
  import('./store/store'),
])

// Lets end-to-end checks drive the app during development.
if (import.meta.env.DEV || new URLSearchParams(location.search).has('debug')) Object.assign(window, { __hp: { useStore } })

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <ErrorBoundary>
      <App />
    </ErrorBoundary>
  </StrictMode>,
)
