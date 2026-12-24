import { Component, StrictMode, type ReactNode } from 'react'
import { createRoot } from 'react-dom/client'
import { App } from './App'
import './theme.css'
import './app.css'

// Ask the browser not to evict offline data.
void navigator.storage?.persist?.()

// A new version is picked up quietly: looked for when the app comes back into view, and
// switched to once it's out of sight with nothing half-typed.
const worker = navigator.serviceWorker
if (worker?.controller) {
  let ready = false
  let checked = Date.now()
  const swap = () => {
    const typing = [...document.querySelectorAll<HTMLInputElement>('input, textarea')].some((field) => field.value)
    if (ready && document.hidden && !typing && !document.querySelector('dialog[open]')) location.reload()
  }
  worker.addEventListener('controllerchange', () => {
    ready = true
    setTimeout(swap, 2000)
  })
  document.addEventListener('visibilitychange', () => {
    // Time for the last change to be stored first.
    if (document.hidden) setTimeout(swap, 2000)
    else if (Date.now() - checked > 30 * 60_000) {
      checked = Date.now()
      void worker
        .getRegistration()
        .then((r) => r?.update())
        .catch(() => {})
    }
  })
}

// If something unexpected breaks the page, say so instead of going blank.
class Guard extends Component<{ children: ReactNode }, { broken: boolean }> {
  state = { broken: false }
  static getDerivedStateFromError = () => ({ broken: true })
  render() {
    if (!this.state.broken) return this.props.children
    return (
      <main className="signin">
        <h1>Something went wrong</h1>
        <p>Your tasks are safe. Reloading usually fixes this.</p>
        <button className="button" type="button" onClick={() => location.reload()}>
          Reload
        </button>
      </main>
    )
  }
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <Guard>
      <App />
    </Guard>
  </StrictMode>,
)
