import { StrictMode } from 'react'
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

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
)
