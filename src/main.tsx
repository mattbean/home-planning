import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import App from './App'
import { ErrorBoundary } from './components/ErrorBoundary'
import { useStore } from './store/store'
import './styles.css'

// Lets end-to-end checks drive the app during development.
if (import.meta.env.DEV || new URLSearchParams(location.search).has('debug')) Object.assign(window, { __hp: { useStore } })

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <ErrorBoundary>
      <App />
    </ErrorBoundary>
  </StrictMode>,
)
