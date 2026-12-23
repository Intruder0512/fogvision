export interface Box {
  /** Fractions of the picture, from its top-left corner. */
  x: number
  y: number
  w: number
  h: number
}

export interface Detection extends Box {
  label: string
  group: Group
  score: number
}

export type Group = 'person' | 'vehicle' | 'animal' | 'sign'

export interface Track extends Detection {
  id: number
  /** Seconds until contact if the closing speed stays the same. Null when not closing. */
  contact: number | null
  /** Closing fast, in the path ahead. */
  danger: boolean
}

interface State extends Track {
  hits: number
  misses: number
  /** When the object started closing in, if it is. */
  closingSince: number | null
  closingHits: number
  /** Recent heights, for measuring how fast the object grows. */
  history: { t: number; h: number }[]
}

const MATCH_IOU = 0.25
const MAX_MISSES = 3
/** How far back growth is measured. Slow phones detect less often, so they get a longer window. */
const HISTORY_MS = 1200
const SLOW_HISTORY_MS = 3000
const MIN_POINTS = 4
const ALERT_SECONDS = 2.5

export function iou(a: Box, b: Box): number {
  const w = Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x)
  const h = Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y)
  if (w <= 0 || h <= 0) return 0
  return (w * h) / (a.w * a.h + b.w * b.h - w * h)
}

/**
 * Follows objects between detector runs, which steadies the boxes and removes one-off mistakes.
 *
 * It also spots objects that are closing in. No distance is needed for that: if an object's
 * height grows by a fraction r each second, contact is about 1/r seconds away, whatever its size
 * or the camera's zoom.
 */
export class Tracker {
  private tracks: State[] = []
  private nextId = 1

  reset() {
    this.tracks = []
  }

  update(detections: Detection[], now: number): Track[] {
    const pairs: { t: State; d: Detection; score: number }[] = []
    for (const t of this.tracks) {
      for (const d of detections) {
        const score = t.group === d.group ? iou(t, d) : 0
        if (score > MATCH_IOU) pairs.push({ t, d, score })
      }
    }
    pairs.sort((a, b) => b.score - a.score)
    const usedTracks = new Set<State>()
    const usedDetections = new Set<Detection>()
    for (const { t, d } of pairs) {
      if (usedTracks.has(t) || usedDetections.has(d)) continue
      usedTracks.add(t)
      usedDetections.add(d)
      this.follow(t, d, now)
    }
    for (const t of this.tracks) {
      if (usedTracks.has(t)) continue
      t.misses++
      t.danger = false
      t.closingHits = 0
      t.closingSince = null
    }
    this.tracks = this.tracks.filter((t) => t.misses <= MAX_MISSES)
    for (const d of detections) {
      if (usedDetections.has(d)) continue
      this.tracks.push({
        ...d, id: this.nextId++, contact: null, danger: false, hits: 1, misses: 0, closingHits: 0, closingSince: null,
        history: [{ t: now, h: d.h }],
      })
    }
    return this.tracks.filter((t) => t.hits >= 2)
      .map(({ hits: _h, misses: _m, closingHits: _c, closingSince: _s, history: _i, ...track }) => track)
  }

  private follow(t: State, d: Detection, now: number) {
    const k = 0.6
    t.x += (d.x - t.x) * k
    t.y += (d.y - t.y) * k
    t.w += (d.w - t.w) * k
    t.h += (d.h - t.h) * k
    // Keep the first name unless the new one is clearly better, so "car" and "truck" don't flicker.
    if (d.label === t.label) t.score = d.score
    else if (d.score > t.score + 0.1) Object.assign(t, { label: d.label, score: d.score })
    t.hits++
    t.misses = 0
    t.history.push({ t: now, h: d.h })
    t.history = t.history.filter((p, i, all) =>
      now - p.t <= (i >= all.length - MIN_POINTS ? SLOW_HISTORY_MS : HISTORY_MS))

    // Edges cut an object off, which makes its height meaningless.
    const cut = d.y < 0.01 && d.y + d.h > 0.99
    t.contact = cut ? null : timeToContact(t.history)
    const inPath = t.x < 0.62 && t.x + t.w > 0.38
    const closing = t.contact !== null && t.contact < ALERT_SECONDS && inPath && t.h > 0.12 && t.group !== 'sign'
    t.closingHits = closing ? t.closingHits + 1 : 0
    t.closingSince = closing ? t.closingSince ?? now : null
    // Seen twice at least, and for a fifth of a second, so one bad box does not raise an alarm.
    t.danger = t.closingHits >= 2 && now - t.closingSince! >= 200
  }
}

/** Fits a straight line through log(height) over time; its slope is the growth rate. */
export function timeToContact(history: { t: number; h: number }[]): number | null {
  const n = history.length
  if (n < MIN_POINTS || history[n - 1].t - history[0].t < 400) return null
  let mt = 0
  let my = 0
  for (const p of history) {
    mt += p.t / n
    my += Math.log(p.h) / n
  }
  let ty = 0
  let tt = 0
  for (const p of history) {
    ty += (p.t - mt) * (Math.log(p.h) - my)
    tt += (p.t - mt) ** 2
  }
  const rate = (ty / tt) * 1000
  // The fit describes the middle of the window; contact is counted from its end.
  const seconds = 1 / rate - (history[n - 1].t - mt) / 1000
  return rate > 0.05 ? Math.max(0, seconds) : null
}
