import { Component, type ReactNode } from 'react'
import { newProject, useStore } from '../store/store'

/** If something ever fails to draw, offer a way back instead of a blank page. */
export class ErrorBoundary extends Component<{ children: ReactNode }, { failed: boolean }> {
  state = { failed: false }

  static getDerivedStateFromError() {
    return { failed: true }
  }

  componentDidCatch(error: unknown) {
    console.error(error)
  }

  private retry(fn: () => void) {
    fn()
    this.setState({ failed: false })
  }

  render() {
    if (!this.state.failed) return this.props.children
    const st = useStore.getState()
    return (
      <div className="crash">
        <div className="empty-card">
          <h1>Something went wrong drawing this plan</h1>
          <p>Your other plans are safe. Try undoing the last change, or open a blank plan.</p>
          <div className="empty-actions">
            {st.past.length > 0 && (
              <button className="btn primary" onClick={() => this.retry(() => st.undo())}>
                Undo last change
              </button>
            )}
            <button className="btn" onClick={() => this.retry(() => st.replaceProject(newProject(st.project.units)))}>
              Open a blank plan
            </button>
          </div>
        </div>
      </div>
    )
  }
}
