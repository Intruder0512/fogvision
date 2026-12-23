import '@fontsource-variable/overpass'
import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { App } from './App'
import './styles.css'

createRoot(document.getElementById('root')!).render(<StrictMode><App /></StrictMode>)

if (import.meta.env.PROD && 'serviceWorker' in navigator) {
  navigator.serviceWorker.addEventListener('message', ({ data }) => {
    if (data !== 'save-loaded-files') return
    const loaded = performance.getEntriesByType('resource').map((r) => r.name)
    for (const url of new Set([location.pathname, ...loaded])) void fetch(url).catch(() => {})
  })
  void navigator.serviceWorker.register(`${import.meta.env.BASE_URL}sw.js`)
}
