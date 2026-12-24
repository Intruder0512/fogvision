/** The car's speed from the phone's location. Positions stay on the phone and are not stored. */
export type SpeedState = 'off' | 'waiting' | 'on' | 'blocked'

const OLD_MS = 6000
const BLOCKED = 1

export class SpeedMeter {
  state: SpeedState = 'off'
  private watch: number | null = null
  private value = 0
  private at = -Infinity
  private last: { lat: number; lon: number; t: number } | null = null

  constructor(private readonly changed: () => void) {}

  start() {
    if (this.watch !== null) return
    if (!navigator.geolocation) return this.set('blocked')
    this.set('waiting')
    this.watch = navigator.geolocation.watchPosition(
      (p) => this.position(p),
      (e) => {
        if (e.code === BLOCKED) {
          this.stop()
          this.set('blocked')
        }
      },
      { enableHighAccuracy: true, maximumAge: 0 },
    )
  }

  stop() {
    if (this.watch !== null) navigator.geolocation.clearWatch(this.watch)
    this.watch = null
    this.at = -Infinity
    this.last = null
    this.set('off')
  }

  /** Metres a second, or null when there is no recent reading. */
  get speed(): number | null {
    return performance.now() - this.at <= OLD_MS ? this.value : null
  }

  private position({ coords, timestamp }: GeolocationPosition) {
    const here = { lat: coords.latitude, lon: coords.longitude, t: timestamp }
    let speed = coords.speed !== null && coords.speed >= 0 ? coords.speed : null
    if (speed === null) {
      // Some phones only give positions. Those wander, so they are compared a few seconds apart.
      if (!this.last) {
        this.last = here
        return
      }
      const seconds = (here.t - this.last.t) / 1000
      if (seconds < 2 || coords.accuracy > 30) return
      const metres = distance(this.last, here)
      speed = metres < Math.max(3, coords.accuracy * 0.4) ? 0 : metres / seconds
      this.last = here
    }
    this.value = speed
    this.at = performance.now()
    this.set('on')
  }

  private set(state: SpeedState) {
    if (state === this.state) return
    this.state = state
    this.changed()
  }
}

function distance(a: { lat: number; lon: number }, b: { lat: number; lon: number }): number {
  const r = Math.PI / 180
  const x = (b.lon - a.lon) * r * Math.cos(((a.lat + b.lat) / 2) * r)
  const y = (b.lat - a.lat) * r
  return Math.hypot(x, y) * 6_371_000
}
