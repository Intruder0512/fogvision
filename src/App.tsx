import { useCallback, useEffect, useState } from 'react'
import { Home } from './components/Home'
import { Live } from './components/Live'

/** What to open first in the live view. */
export type Opening = { kind: 'camera' } | { kind: 'file'; file: File }

const LIVE = '#live'

export function App() {
  const [live, setLive] = useState(() => location.hash === LIVE)
  const [opening, setOpening] = useState<Opening | null>(null)

  useEffect(() => {
    const follow = () => setLive(location.hash === LIVE)
    window.addEventListener('popstate', follow)
    return () => window.removeEventListener('popstate', follow)
  }, [])

  const open = useCallback((what: Opening) => {
    setOpening(what)
    // A history entry, so the phone's Back button returns to the home page.
    history.pushState({ fromHome: true }, '', LIVE)
    setLive(true)
  }, [])

  const leave = useCallback(() => {
    setOpening(null)
    if (history.state?.fromHome) return history.back()
    history.replaceState(null, '', location.pathname)
    setLive(false)
  }, [])

  return live ? <Live opening={opening} onLeave={leave} /> : <Home onOpen={open} />
}
