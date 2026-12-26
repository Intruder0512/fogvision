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

export type Group = 'person' | 'vehicle' | 'animal'

export interface Track extends Detection {
  id: number
  /** Seconds until contact if the closing speed stays the same. Null when not closing. */
  contact: number | null
  /** Closing fast, in the path ahead. */
  danger: boolean
}

interface State extends Track {
  /** When the box was last right. */
  at: number
  /** Change of the box each second. */
  speed: Box
  hits: number
  misses: number
  /** When the object started closing in, if it is. */
  closingSince: number | null
  closingHits: number
  /** Recent heights, for measuring how fast the object grows. */
  history: { t: number; h: number; w: number }[]
}

/** One look is enough when the detector is this sure. Otherwise the object must be seen twice. */
const SURE = 0.6
/** How far ahead of the last detection a box may be moved. */
const MAX_AHEAD_MS = 500
const SIDES = ['x', 'y', 'w', 'h'] as const
const MATCH_IOU = 0.25
const MAX_MISSES = 2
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
 * Detection takes a moment, and the road moves on meanwhile. So each box also has a speed, and `at`
 * gives the boxes where the objects should be by now.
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

  /** The objects moved to where they should be at `now`. */
  at(now: number): Track[] {
    return this.tracks.filter(shown).map((t) => ({ ...bare(t), ...ahead(t, now) }))
  }

  update(detections: Detection[], now: number): Track[] {
    const expected = new Map(this.tracks.map((t) => [t, ahead(t, now)]))
    const pairs: { t: State; d: Detection; score: number }[] = []
    for (const t of this.tracks) {
      for (const d of detections) {
        const score = t.group === d.group ? Math.max(iou(expected.get(t)!, d), iou(t, d)) : 0
        if (score > MATCH_IOU) pairs.push({ t, d, score })
      }
    }
    pairs.sort((a, b) => b.score - a.score)
    const usedTracks = new Set<State>()
    const usedDetections = new Set<Detection>()
    const pair = () => {
      for (const { t, d } of pairs) {
        if (usedTracks.has(t) || usedDetections.has(d)) continue
        usedTracks.add(t)
        usedDetections.add(d)
        this.follow(t, d, now)
      }
    }
    pair()
    // Something crossing fast no longer overlaps its last box. The nearest one of its size is it.
    pairs.length = 0
    for (const t of this.tracks) {
      for (const d of detections) {
        if (usedTracks.has(t) || usedDetections.has(d) || t.group !== d.group) continue
        const jump = leap(expected.get(t)!, d)
        if (jump < 1.5) pairs.push({ t, d, score: -jump })
      }
    }
    pairs.sort((a, b) => b.score - a.score)
    pair()
    for (const t of this.tracks) {
      if (usedTracks.has(t)) continue
      t.misses++
      Object.assign(t, expected.get(t), { at: now })
      for (const s of SIDES) t.speed[s] *= 0.6
      t.danger = false
      t.closingHits = 0
      t.closingSince = null
    }
    // Something seen only once or twice is dropped at once: it leaves no empty box behind.
    this.tracks = this.tracks.filter((t) => t.misses <= (t.hits < 4 ? 0 : MAX_MISSES))
    for (const d of detections) {
      if (usedDetections.has(d)) continue
      this.tracks.push({
        ...d, id: this.nextId++, contact: null, danger: false, hits: 1, misses: 0, closingHits: 0, closingSince: null,
        at: now, speed: { x: 0, y: 0, w: 0, h: 0 }, history: [{ t: now, h: d.h, w: d.w }],
      })
    }
    return this.tracks.filter(shown).map(bare)
  }

  private follow(t: State, d: Detection, now: number) {
    const seconds = (now - t.at) / 1000
    let expected = ahead(t, now)
    // A jump: more likely another object than a sudden move, so no speed is taken from it.
    if (t.hits > 1 && iou(expected, d) < 0.4) {
      const moves = seconds > 0.02 && t.group === d.group && leap(t, d) < 1.5
      t.speed = { x: moves ? (0.5 * (d.x - t.x)) / seconds : 0, y: 0, w: 0, h: 0 }
      expected = d
    }
    for (const s of SIDES) {
      const off = d[s] - expected[s]
      t[s] = expected[s] + off * 0.65
      if (seconds > 0.02) t.speed[s] += (off / seconds) * (t.hits === 1 ? 0.6 : 0.25)
    }
    t.at = now
    // Keep the first name unless the new one is clearly better, so "car" and "truck" don't flicker.
    if (d.label === t.label) t.score = d.score
    else if (d.score > t.score + 0.1) Object.assign(t, { label: d.label, score: d.score })
    t.hits++
    t.misses = 0
    // A sudden other shape is a new idea of the detector, such as car to bus, and not an approach.
    const last = t.history[t.history.length - 1]
    const shape = (d.w / d.h) * (last.h / last.w)
    const hidden = d.x < 0.01 || d.x + d.w > 0.99
    if (!hidden && (shape > 1.3 || shape < 1 / 1.3)) t.history = []
    t.history.push({ t: now, h: d.h, w: d.w })
    t.history = t.history.filter((p, i, all) =>
      now - p.t <= (i >= all.length - MIN_POINTS ? SLOW_HISTORY_MS : HISTORY_MS))

    // Edges cut an object off, which makes its height meaningless.
    const cut = d.y < 0.01 && d.y + d.h > 0.99
    t.contact = cut ? null : timeToContact(t.history)
    // What comes nearer grows in both directions, unless the edge of the picture hides its side.
    const wider = hidden ? 0 : timeToContact(t.history.map((p) => ({ t: p.t, h: p.w })))
    const inPath = t.x < 0.62 && t.x + t.w > 0.38
    const closing = t.contact !== null && t.contact < ALERT_SECONDS && wider !== null && wider < 2 * ALERT_SECONDS && inPath && t.h > 0.12
    t.closingHits = closing ? t.closingHits + 1 : 0
    t.closingSince = closing ? t.closingSince ?? now : null
    // Seen twice at least, and for a fifth of a second, so one bad box does not raise an alarm.
    t.danger = t.closingHits >= 2 && now - t.closingSince! >= 200
  }
}

/** How far `d` lies from `b`, in box sizes. Infinite when it is too high, too low or another size. */
function leap(b: Box, d: Box): number {
  const w = (b.w + d.w) / 2
  const h = (b.h + d.h) / 2
  const size = (d.w * d.h) / (b.w * b.h)
  if (size < 0.5 || size > 2 || Math.abs(d.y + d.h / 2 - b.y - b.h / 2) > 0.4 * h) return Infinity
  return Math.abs(d.x + d.w / 2 - b.x - b.w / 2) / w
}

const shown = (t: State) => t.hits >= 2 || t.score >= SURE

function bare({
  hits: _h, misses: _m, closingHits: _c, closingSince: _s, history: _i, at: _a, speed: _v, ...track
}: State): Track {
  return track
}

function ahead(t: State, now: number): Box {
  const s = Math.max(0, Math.min(MAX_AHEAD_MS, now - t.at)) / 1000
  const { speed } = t
  return {
    x: t.x + speed.x * s, y: t.y + speed.y * s, w: Math.max(0.005, t.w + speed.w * s), h: Math.max(0.005, t.h + speed.h * s),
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
