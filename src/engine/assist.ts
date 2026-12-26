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
  /** Whether the picture shows the car standing still, or null when it cannot be told. */
  still?: boolean | null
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
  /** 1 is too close. 2 is so close that you should act now. */
  close: 0 | 1 | 2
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
  private close: 0 | 1 | 2 = 0
  private closeId: number | null = null
  private path: { t: number; z: number }[] = []
  private drivingSince: number | null = null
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
    this.close = 0
    this.closeId = null
    this.path = []
    this.drivingSince = null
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
    if (!found) this.close = 0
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
      if (!best || metres < best.metres) best = { id: t.id, label: t.label, metres, gap: null, close: 0 }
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

  private withGap(lead: Lead, input: AssistInput, warn: boolean): Lead {
    const { speed, now } = input
    if (lead.id !== this.closeId) {
      this.closeId = lead.id
      this.closeSince = null
      this.close = 0
      this.path = []
    }
    this.path = this.path.filter((p) => now - p.t <= 1200)
    this.path.push({ t: now, z: lead.metres })
    const gap = speed === null || speed < 20 * KMH ? null : lead.metres / speed

    let level: 0 | 1 | 2 = 0
    if (gap !== null) {
      // A little slack on the way out, so the warning does not flicker.
      level = gap < 1 ? 2 : gap < (this.close ? 2.3 : 2) ? 1 : 0
    } else if (this.approaching(now) && !(input.still || (speed !== null && speed < 0.8))) {
      // Slow traffic, or no speed: short gaps are normal, so only rolling towards someone counts.
      const far = speed === null ? 2 : 1
      level = lead.metres < 3 * far ? 2 : lead.metres < 5 * far ? 1 : 0
    }
    if (!level) {
      this.closeSince = null
      this.close = 0
    } else {
      this.closeSince ??= now
      // It must stay so for a moment, as one wrong box can look close.
      if (this.close || now - this.closeSince >= (gap === null ? 400 : level === 2 ? 700 : 1500)) this.close = level
    }
    return { ...lead, gap, close: warn ? this.close : 0 }
  }

  /** True when the vehicle in front has come nearer by more than half a metre a second. */
  private approaching(now: number): boolean {
    const first = this.path[0]
    const last = this.path[this.path.length - 1]
    return now - first.t >= 600 && (first.z - last.z) / ((now - first.t) / 1000) > 0.5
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

  private watchStandstill(lead: Lead | null, { speed, still, now }: AssistInput): boolean {
    // The picture knows first. The phone's speed settles it when both are known and the car clearly drives.
    const standing = speed === null ? still === true : speed <= 1.2 || (still === true && speed < 4)
    if (!standing) {
      // One odd picture, such as a bus going past, does not count as driving off.
      this.drivingSince ??= now
      if (now - this.drivingSince < 700 && (speed === null || speed < 4)) return now < this.movedUntil
      this.standing = null
      this.movedUntil = 0
      return false
    }
    this.drivingSince = null
    if (!lead) return now < this.movedUntil
    const s = this.standing
    // The detector may lose a vehicle for a moment and give it a new number.
    if (s && s.id !== lead.id && Math.abs(lead.metres - s.z) < 0.3 * s.z) s.id = lead.id
    if (!s || s.id !== lead.id) {
      if (lead.metres < 12) {
        this.standing = { id: lead.id, since: now, z: lead.metres }
        this.awaySince = null
      }
    } else if (lead.metres > s.z * 1.25 && lead.metres - s.z > 1.2) {
      this.awaySince ??= now
      if (now - s.since >= 2000 && now - this.awaySince >= 500) {
        this.movedUntil = now + 5000
        this.standing = null
      }
    } else {
      this.awaySince = null
      // Settle on the usual distance, but do not creep along with a vehicle that is leaving.
      if (now - s.since < 2000 || lead.metres < s.z) s.z += (lead.metres - s.z) * 0.2
    }
    return now < this.movedUntil
  }
}
