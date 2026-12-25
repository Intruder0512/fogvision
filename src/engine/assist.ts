/*
 * Driver assist: which vehicle is in front, roughly how far away it is, and the warnings that follow
 * from that. Everything here is an estimate from one camera.
 */
import type { Lanes } from './lanes'
import type { Box, Track } from './tracker'

export interface AssistOptions {
  drift: boolean
  gap: boolean
  moved: boolean
  /** Correction for this phone: shown distance = estimate x this. */
  distanceScale: number
}

export interface AssistInput {
  tracks: Track[]
  lanes: Lanes | null
  /** Metres a second, or null when it is not known. */
  speed: number | null
  /** Width divided by height of the picture. */
  aspect: number
  zoom: number
  now: number
}

export interface Lead {
  id: number
  label: string
  metres: number
  /** Seconds until the car reaches the place where that vehicle is now. Null below 20 km/h. */
  gap: number | null
  tooClose: boolean
}

export interface AssistReading {
  lead: Lead | null
  lanes: Lanes | null
  drift: 'left' | 'right' | null
  /** The vehicle in front has driven off while this car stood still. */
  moved: boolean
}

/** Focal length of a usual phone camera when filming, as a share of the picture's long side. */
const FOCAL = 0.78

/** Real sizes in metres, seen from behind. `side` is the width to height ratio of a side view. */
const SIZES: Record<string, { width: number; height: number; side: number; useHeight?: boolean }> = {
  Car: { width: 1.7, height: 1.5, side: 1.6 },
  Truck: { width: 2.4, height: 3, side: 1.25 },
  Bus: { width: 2.5, height: 3.1, side: 1.25 },
  Motorcycle: { width: 0.75, height: 1.15, side: 1, useHeight: true },
  Bicycle: { width: 0.6, height: 1.05, side: 1, useHeight: true },
}

const HALF_PATH = 1.5
const CAR_HALF_WIDTH = 0.85
const KMH = 1 / 3.6

/** Metres to a vehicle from its size in the picture, or null if it cannot be told. */
export function estimateDistance(t: Track, aspect: number, zoom: number): number | null {
  const size = SIZES[t.label]
  if (!size || t.w <= 0 || t.h <= 0) return null
  // Work in units of the picture's height. The focal length follows the long side.
  const focal = FOCAL * zoom * Math.max(aspect, 1)
  const w = t.w * aspect
  // A box cut off by the edge has lost some of its width.
  const cut = t.x < 0.005 || t.x + t.w > 0.995
  // Cut off on all sides means very close. What is left of the width still gives an upper limit.
  const cutHeight = t.y < 0.005 || t.y + t.h > 0.995
  if (!cutHeight && (size.useHeight || cut || w / t.h > size.side)) return (focal * size.height) / t.h
  return (focal * size.width) / w
}

/** Where the horizon is in the picture, from the camera's tilt. */
export function horizonAt(tilt: number, aspect: number, zoom: number): number {
  return 0.5 + Math.tan((tilt * Math.PI) / 180) * FOCAL * zoom * Math.max(aspect, 1)
}

/**
 * True for the car's own bonnet, dashboard or instruments, which the detector often calls a car.
 * Every vehicle on the road is about as tall as the camera or taller, so its top reaches the horizon.
 */
export function isOwnCar(b: Box, horizon: number): boolean {
  if (b.y + b.h < 0.97) return false
  return b.y > horizon + 0.12 || (b.w > 0.85 && b.y > 0.3)
}

/** "3 m" up close, then in steps of 5, because the estimate is no better than that. */
export function roundDistance(metres: number): string {
  if (metres > 60) return 'over 60 m'
  if (metres < 10) return `${Math.max(1, Math.round(metres))} m`
  return `${Math.round(metres / 5) * 5} m`
}

export class DriveAssist {
  private distances = new Map<number, { z: number; t: number }>()
  private leadId: number | null = null
  private closeSince: number | null = null
  private tooClose = false
  private standing: { id: number; since: number; z: number } | null = null
  private awaySince: number | null = null
  private movedUntil = 0
  private lateral: { t: number; left: number | null; right: number | null }[] = []
  private driftUntil = 0
  private drift: 'left' | 'right' | null = null
  /** Which side may warn again. A side is re-armed once the car is well inside the lane. */
  private armed = { left: true, right: true }

  reset() {
    this.distances.clear()
    this.leadId = null
    this.closeSince = null
    this.tooClose = false
    this.standing = null
    this.awaySince = null
    this.movedUntil = 0
    this.lateral = []
    this.driftUntil = 0
    this.drift = null
    this.armed = { left: true, right: true }
  }

  update(input: AssistInput, o: AssistOptions): AssistReading {
    const found = this.findLead(input, o.distanceScale)
    const lead = found && this.withGap(found, input, o.gap)
    return {
      lead, lanes: input.lanes,
      drift: o.drift ? this.watchLane(input) : null,
      moved: o.moved && this.watchStandstill(lead, input),
    }
  }

  // ---- The vehicle in front ----

  private findLead(i: AssistInput, scale: number): Lead | null {
    const focal = FOCAL * i.zoom * Math.max(i.aspect, 1)
    let best: Lead | null = null
    const present = new Set<number>()
    for (const t of i.tracks) {
      if (t.group !== 'vehicle') continue
      const raw = estimateDistance(t, i.aspect, i.zoom)
      if (raw === null) continue
      present.add(t.id)
      const old = this.distances.get(t.id)
      const k = old ? 1 - Math.exp(-(i.now - old.t) / 350) : 1
      const z = old ? old.z + (raw - old.z) * k : raw
      this.distances.set(t.id, { z, t: i.now })
      if (!this.inPath(t, z, i, focal)) continue
      const metres = z * scale
      if (!best || metres < best.metres) best = { id: t.id, label: t.label, metres, gap: null, tooClose: false }
    }
    for (const id of this.distances.keys()) if (!present.has(id)) this.distances.delete(id)
    this.leadId = best?.id ?? null
    return best
  }

  private inPath(t: Track, z: number, i: AssistInput, focal: number): boolean {
    const x = t.x + t.w / 2
    // The one already in front gets more room, so the choice does not flicker.
    const kept = t.id === this.leadId
    const { lanes } = i
    if (lanes && lanes.left !== null && lanes.right !== null) {
      const down = t.y + t.h - lanes.y
      if (down > 0.01) {
        const slope = ((x - lanes.x) * lanes.aspect) / down
        const room = kept ? 0.35 : 0.1
        return slope > lanes.left - room && slope < lanes.right + room
      }
    }
    const sideways = ((x - (lanes?.x ?? 0.5)) * i.aspect * z) / focal
    return Math.abs(sideways) < (kept ? HALF_PATH + 0.6 : HALF_PATH) + 0.015 * z
  }

  private withGap(lead: Lead, { speed, now }: AssistInput, warn: boolean): Lead {
    if (speed === null || speed < 20 * KMH) {
      this.closeSince = null
      this.tooClose = false
      return lead
    }
    const gap = lead.metres / speed
    if (gap < 2) this.closeSince ??= now
    else this.closeSince = null
    if (this.closeSince !== null && now - this.closeSince >= 1500) this.tooClose = true
    else if (gap > 2.3) this.tooClose = false
    return { ...lead, gap, tooClose: warn && this.tooClose }
  }

  // ---- Leaving the lane ----

  private watchLane({ lanes, speed, now }: AssistInput): 'left' | 'right' | null {
    if (now > this.driftUntil) this.drift = null
    this.lateral = this.lateral.filter((p) => now - p.t <= 900)
    this.lateral.push({ t: now, left: lanes?.leftMetres ?? null, right: lanes?.rightMetres ?? null })
    // Below 30 km/h people steer around things all the time.
    if (speed !== null && speed < 30 * KMH) return this.drift
    for (const side of ['left', 'right'] as const) {
      const here = lanes?.[side === 'left' ? 'leftMetres' : 'rightMetres'] ?? null
      if (here === null) continue
      if (here > CAR_HALF_WIDTH + 0.3) this.armed[side] = true
      const before = this.lateral.find((p) => p[side] !== null)
      if (!before || now - before.t < 400) continue
      const towards = (before[side]! - here) / ((now - before.t) / 1000)
      if (this.armed[side] && here < CAR_HALF_WIDTH - 0.05 && towards > 0.15 && towards < 2.5) {
        this.armed[side] = false
        this.drift = side
        this.driftUntil = now + 2000
      }
    }
    return this.drift
  }

  // ---- Waiting behind someone ----

  private watchStandstill(lead: Lead | null, { speed, now }: AssistInput): boolean {
    // Without a known speed, a gap that opens in moving traffic would look the same.
    if (speed === null || speed > 1.2) {
      this.standing = null
      this.movedUntil = 0
      return false
    }
    if (lead && lead.metres < 12 && (!this.standing || this.standing.id !== lead.id)) {
      this.standing = { id: lead.id, since: now, z: lead.metres }
      this.awaySince = null
    } else if (lead && this.standing) {
      const s = this.standing
      const away = lead.metres > s.z * 1.25 && lead.metres - s.z > 1.2
      if (!away) {
        this.awaySince = null
        // Settle on the usual distance, but do not creep along with a vehicle that is leaving.
        if (now - s.since < 3000 || lead.metres < s.z) s.z += (lead.metres - s.z) * 0.2
      } else {
        this.awaySince ??= now
        if (now - s.since >= 3000 && now - this.awaySince >= 500) {
          this.movedUntil = now + 5000
          this.standing = null
        }
      }
    }
    return now < this.movedUntil
  }
}
