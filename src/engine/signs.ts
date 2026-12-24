import SIGNS from './signs.json'
import { iou, type Box } from './tracker'

/** One of the signs the reader knows. The position in the list is the network's class number. */
export interface SignKind {
  id: string
  name: string
  group: 'rule' | 'speed' | 'must' | 'warn'
}

export const SIGN_KINDS = SIGNS as SignKind[]

/** The pictures are in one file, this many to a row, in class order. */
export const SPRITE_COLUMNS = 12
export const SPRITE_CELL = 96

export interface SignSighting extends Box {
  kind: number
  score: number
}

/** A sign that is, or recently was, in view. */
export interface ShownSign {
  kind: number
  /** Where it is in the picture now, or null once it has gone out of view. */
  box: Box | null
}

interface Candidate {
  box: Box
  votes: Map<number, number>
  sightings: number
  lastSeen: number
}

const KEEP_MS = 12_000
const KEEP_SPEED_MS = 60_000
const LOST_MS = 900
const MAX_SHOWN = 4
/** Total confidence needed before a sign is shown: two good looks, or a few weaker ones. */
const NEEDED = 1.5

/**
 * Turns single sightings into a steady list. A sign is shown only after several looks agree, and
 * stays for a while after the car has passed it. A speed limit stays longer, until another replaces it.
 */
export class SignMemory {
  private candidates: Candidate[] = []
  private shown: { kind: number; at: number; box: Box | null }[] = []

  reset() {
    this.candidates = []
    this.shown = []
  }

  /** `sure` skips the wait, for a photo, where there is only one look. */
  update(sightings: SignSighting[], now: number, sure = false): ShownSign[] {
    const free = new Set(this.candidates)
    for (const s of sightings) {
      let best: Candidate | null = null
      let bestScore = 0.1
      for (const c of free) {
        const score = Math.max(iou(c.box, s), nearness(c.box, s))
        if (score > bestScore) {
          best = c
          bestScore = score
        }
      }
      if (best) {
        free.delete(best)
      } else {
        best = { box: s, votes: new Map(), sightings: 0, lastSeen: now }
        this.candidates.push(best)
      }
      best.box = { x: s.x, y: s.y, w: s.w, h: s.h }
      best.lastSeen = now
      best.sightings++
      best.votes.set(s.kind, (best.votes.get(s.kind) ?? 0) + s.score)
    }
    this.candidates = this.candidates.filter((c) => now - c.lastSeen <= LOST_MS)

    for (const s of this.shown) s.box = null
    for (const c of this.candidates) {
      const [first, second] = [...c.votes].sort((a, b) => b[1] - a[1])
      const clear = !second || first[1] > 2 * second[1]
      if (sure || (first[1] >= NEEDED && clear)) this.show(first[0], c)
    }
    this.shown = this.shown
      .filter((s) => now - s.at <= (SIGN_KINDS[s.kind].group === 'speed' ? KEEP_SPEED_MS : KEEP_MS))
      .slice(0, MAX_SHOWN)
    return this.shown.map(({ kind, box }) => ({ kind, box }))
  }

  private show(kind: number, c: Candidate) {
    const known = this.shown.find((s) => s.kind === kind)
    if (known) {
      known.at = c.lastSeen
      known.box = c.box
      return
    }
    if (SIGN_KINDS[kind].group === 'speed') {
      this.shown = this.shown.filter((s) => SIGN_KINDS[s.kind].group !== 'speed')
    }
    this.shown.unshift({ kind, at: c.lastSeen, box: c.box })
  }
}

/** Small boxes stop overlapping when the car moves, so closeness counts as well. From 0 to 1. */
function nearness(a: Box, b: Box): number {
  const size = Math.max(a.w, b.w, a.h, b.h)
  const dx = a.x + a.w / 2 - b.x - b.w / 2
  const dy = a.y + a.h / 2 - b.y - b.h / 2
  const ratio = (a.h * a.w) / (b.h * b.w)
  if (ratio > 3 || ratio < 1 / 3) return 0
  return Math.max(0, 1 - Math.hypot(dx, dy) / (2 * size))
}
