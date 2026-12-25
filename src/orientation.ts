/*
 * Which way up the phone is held.
 *
 * With the phone's rotation lock on, a phone lying sideways in a car stand still gives the page an
 * upright screen and a camera picture of a road on its side. Gravity shows what is really up.
 */

/** Degrees clockwise that the page must be turned to look upright. */
export type Turn = 0 | 90 | 180 | 270

/** The direction away from the ground, seen from the phone: right, top, and out of the screen. */
export interface Up {
  x: number
  y: number
  z: number
}

/** `beta` and `gamma` as a DeviceOrientationEvent gives them, in degrees. */
export function upFromAngles(beta: number, gamma: number): Up {
  const b = (beta * Math.PI) / 180
  const g = (gamma * Math.PI) / 180
  return { x: -Math.cos(b) * Math.sin(g), y: Math.sin(b), z: Math.cos(b) * Math.cos(g) }
}

/** How far the phone itself is turned, or null when it lies flat or halfway between two positions. */
export function heldAt(up: Up): Turn | null {
  if (Math.hypot(up.x, up.y) < 0.4) return null
  const degrees = (Math.atan2(up.x, up.y) * 180) / Math.PI
  const nearest = Math.round(degrees / 90) * 90
  if (Math.abs(degrees - nearest) > 35) return null
  return (((nearest % 360) + 360) % 360) as Turn
}

export function turnFor(held: Turn, screenAngle: number): Turn {
  return ((((held - screenAngle) % 360) + 360) % 360) as Turn
}

/** Degrees that the back camera looks above the horizon. */
export function cameraTilt(up: Up): number {
  return (Math.asin(Math.max(-1, Math.min(1, -up.z))) * 180) / Math.PI
}

/** iPhones ask before a page may use the motion sensor, and only allow asking after a tap. */
export function allowOrientation() {
  const ask = (globalThis.DeviceOrientationEvent as unknown as { requestPermission?: () => Promise<string> } | undefined)
    ?.requestPermission
  void ask?.().catch(() => {})
}

/** Long enough for the phone to turn the page itself when its rotation lock is off. */
const HOLD_MS = 900

function screenAngle(): number {
  return screen.orientation?.angle ?? (window as { orientation?: number }).orientation ?? 0
}

export function watchOrientation(onTurn: (turn: Turn) => void, onTilt: (degrees: number) => void): () => void {
  let held: Turn = 0
  let known = false
  let next: Turn | null = null
  let since = 0
  let told: Turn = 0
  const tell = () => {
    const turn = known ? turnFor(held, screenAngle()) : 0
    if (turn !== told) onTurn((told = turn))
  }
  const read = (e: DeviceOrientationEvent) => {
    if (e.beta === null || e.gamma === null) return
    const up = upFromAngles(e.beta, e.gamma)
    onTilt(cameraTilt(up))
    const now = heldAt(up)
    if (now !== next) {
      next = now
      since = e.timeStamp
    }
    // The first reading counts at once, so the view does not start on its side.
    if (now === null || (known && now === held) || (known && e.timeStamp - since < HOLD_MS)) return
    held = now
    known = true
    tell()
  }
  const screenTurned = () => {
    if (next !== null) held = next
    tell()
  }
  window.addEventListener('deviceorientation', read)
  screen.orientation?.addEventListener?.('change', screenTurned)
  window.addEventListener('orientationchange', screenTurned)
  return () => {
    window.removeEventListener('deviceorientation', read)
    screen.orientation?.removeEventListener?.('change', screenTurned)
    window.removeEventListener('orientationchange', screenTurned)
  }
}
