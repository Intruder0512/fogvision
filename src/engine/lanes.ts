/*
 * Finds the painted lines on both sides of the car, without a neural network.
 *
 * On a flat road every lane line runs through one point on the horizon, the vanishing point. A line's
 * slope from there, m = (pixels sideways) / (pixels down), equals its sideways distance from the
 * camera divided by the camera's height. So the slope says how far away the line is, whatever the
 * zoom and wherever the phone points.
 */

/** A small picture: one brightness value per pixel, top row first. */
export interface GreyPicture {
  data: Uint8Array
  width: number
  height: number
}

export interface Lanes {
  /** The vanishing point, as fractions of the picture's width and height. */
  x: number
  y: number
  /** Width divided by height of the picture. */
  aspect: number
  /** Slopes of the lines, negative on the left. Null when that line is not seen. */
  left: number | null
  right: number | null
  /** Metres from the middle of the car to each line. */
  leftMetres: number | null
  rightMetres: number | null
  /** Where the road ends and the car's own dashboard begins, as a fraction of the height. */
  floor: number
}

interface Point {
  x: number
  y: number
}

/** One side's line over time. `since` is when it became steady. */
interface Side {
  m: number
  t: number
  since: number
}

/** x = a + b * y */
interface Line {
  a: number
  b: number
  score: number
}

const LANE_METRES = 3.5
const STRIPE_METRES = 0.15
const CAMERA_METRES = 1.3
/** Dashes are short, so points from a few pictures are looked at together. */
const REMEMBER_MS = 450
const TRIES = 260
const MIN_SCORE = 0.22
/** How far the horizon may be from where the phone's tilt puts it, as a fraction of the height. */
const HORIZON_ROOM = 0.13
const LOST_MS = 900
const STEADY_MS = 700
/** A bigger jump than this between two pictures means the line is not reliable. */
const JUMP = 0.22

export class LaneFinder {
  private recent: { t: number; points: Point[] }[] = []
  private vanishing: Point | null = null
  private agreed = 0
  private left: Side | null = null
  private right: Side | null = null
  private cameraHeight = CAMERA_METRES
  private floors: number[] = []
  private level = 0.47
  private seed = 1

  reset() {
    this.recent = []
    this.vanishing = null
    this.agreed = 0
    this.left = null
    this.right = null
    this.cameraHeight = CAMERA_METRES
    this.floors = []
    this.seed = 1
  }

  /**
   * `lowest` is how far down the road can be visible, and `level` where the horizon should be, from the
   * phone's tilt. Both are fractions of the height.
   */
  update(p: GreyPicture, now: number, lowest = 0.95, level = 0.47): Lanes | null {
    this.level = level
    if (this.vanishing && Math.abs(this.vanishing.y / p.height - level) > HORIZON_ROOM + 0.03) {
      this.vanishing = this.left = this.right = null
      this.agreed = 0
    }
    const horizon = this.vanishing?.y ?? p.height * level
    this.floors.push(roadEnd(p, horizon))
    if (this.floors.length > 15) this.floors.shift()
    const floor = Math.min(lowest, [...this.floors].sort((a, b) => a - b)[this.floors.length >> 1])
    this.recent = this.recent.filter((r) => now - r.t <= REMEMBER_MS && r.t <= now)
    this.recent.push({ t: now, points: stripePoints(p, horizon, floor) })
    const lines = this.findLines(p, horizon, floor)
    this.place(p, lines)
    if (!this.vanishing || this.agreed < 3) return null
    this.follow(lines, now)
    // On bends and in broken shade the lines jump about. Showing nothing is better than a wrong lane.
    const steady = (s: Side | null) => (s && now - s.since >= STEADY_MS ? s : null)
    const left = steady(this.left)
    const right = steady(this.right)
    if (!left && !right) return null
    const h = this.cameraHeight
    return {
      x: this.vanishing.x / p.width, y: this.vanishing.y / p.height, aspect: p.width / p.height,
      left: left?.m ?? null, right: right?.m ?? null,
      leftMetres: left ? -left.m * h : null, rightMetres: right ? right.m * h : null, floor,
    }
  }

  /** Tries lines through random pairs of points and keeps those that most rows agree with. */
  private findLines(p: GreyPicture, horizon: number, floor: number): Line[] {
    let points = this.recent.flatMap((r) => r.points)
    const found: Line[] = []
    const bottom = p.height * floor
    const rows = Math.max(1, (bottom - horizon) / 2)
    const v = this.agreed >= 3 ? this.vanishing : null
    const seen = new Uint8Array(p.height)
    /** Rows with a point on the line, or on its neighbour `k` steps to the side. */
    const rowsOn = (a: number, b: number, k: number) => {
      seen.fill(0)
      let hits = 0
      for (const { x, y } of points) {
        const room = near(y, horizon)
        if (seen[y] || Math.abs(a + b * y + k * room - x) > room) continue
        seen[y] = 1
        hits++
      }
      return hits
    }
    for (let n = 0; n < 5 && points.length > 12; n++) {
      let best: Line | null = null
      for (let i = 0; i < TRIES; i++) {
        const q = points[this.random(points.length)]
        const r = v && i % 2 ? v : points[this.random(points.length)]
        const dy = r.y - q.y
        if (Math.abs(dy) < p.height * 0.1) continue
        const b = (r.x - q.x) / dy
        const a = q.x - b * q.y
        const top = a + b * horizon
        if (v ? Math.abs(top - v.x) > p.width * 0.035 : top < p.width * 0.2 || top > p.width * 0.8) continue
        // Lines farther away than about two lanes are not useful.
        if (Math.abs(b) > 5) continue
        const least = Math.max(MIN_SCORE, best?.score ?? 0) * rows
        const on = rowsOn(a, b, 0)
        if (on < least) continue
        // A painted line has bare road beside it. A striped kerb or a patchy shadow has points everywhere.
        const score = (on - 0.6 * (rowsOn(a, b, -3) + rowsOn(a, b, 3))) / rows
        if (!best || score > best.score) best = { a, b, score }
      }
      if (!best || best.score < MIN_SCORE) break
      const line = refine(best, points, horizon)
      found.push(line)
      points = points.filter(({ x, y }) => Math.abs(line.a + line.b * y - x) > 2.5 * near(y, horizon))
    }
    return found
  }

  /** Updates the vanishing point from the two clearest lines that form a believable lane. */
  private place(p: GreyPicture, lines: Line[]) {
    let best: { at: Point; score: number } | null = null
    for (const l of lines) {
      for (const r of lines) {
        if (r.b - l.b < 1.2 || r.b - l.b > 6.5) continue
        const y = (l.a - r.a) / (r.b - l.b)
        const at = { x: l.a + l.b * y, y }
        if (at.x < p.width * 0.2 || at.x > p.width * 0.8 || Math.abs(y / p.height - this.level) > HORIZON_ROOM) continue
        const score = l.score + r.score
        if (!best || score > best.score) best = { at, score }
      }
    }
    if (!best) return
    const v = this.vanishing
    if (!v) {
      this.vanishing = best.at
      return
    }
    const off = Math.hypot(best.at.x - v.x, best.at.y - v.y) / p.width
    if (off < 0.05) {
      this.agreed = Math.min(20, this.agreed + 1)
      const k = this.agreed < 6 ? 0.4 : 0.15
      v.x += (best.at.x - v.x) * k
      v.y += (best.at.y - v.y) * k
    } else if (--this.agreed < 0) {
      this.agreed = 0
      this.vanishing = best.at
    }
  }

  /** Picks the line on each side of the car and smooths it. */
  private follow(lines: Line[], now: number) {
    const v = this.vanishing!
    const slopes = lines
      .filter((l) => Math.abs(l.a + l.b * v.y - v.x) < 14)
      .map((l) => ({ m: l.b, score: l.score }))
    // A line the car has driven over belongs to the other side now.
    if (this.left && this.left.m > 0.15) {
      this.right = this.left
      this.left = null
    } else if (this.right && this.right.m < -0.15) {
      this.left = this.right
      this.right = null
    }
    const wide = LANE_METRES / this.cameraHeight
    const pick = (old: Side | null, side: 1 | -1, other: number | null): Side | null => {
      let best: number | null = null
      let least = Infinity
      for (const { m, score } of slopes) {
        if (old) {
          if (Math.abs(m - old.m) > 0.45) continue
        } else {
          if (m * side < 0.12 || m * side > 0.95 * wide) continue
          if (other !== null && Math.abs(Math.abs(m - other) - wide) > 0.35 * wide) continue
        }
        const cost = (old ? Math.abs(m - old.m) : Math.abs(m)) - 0.4 * score
        if (cost < least) {
          least = cost
          best = m
        }
      }
      if (best === null) return old && now - old.t <= LOST_MS ? old : null
      if (!old) return { m: best, t: now, since: now }
      return { m: old.m + (best - old.m) * 0.45, t: now, since: Math.abs(best - old.m) > JUMP ? now : old.since }
    }
    this.left = pick(this.left, -1, this.right?.m ?? null)
    this.right = pick(this.right, 1, this.left?.m ?? null)
    if (this.left && this.right) {
      const width = this.right.m - this.left.m
      if (width < 0.55 * wide || width > 1.7 * wide) {
        // Not one lane. Keep the line that was seen last, or the nearer one.
        const keepLeft = this.left.t !== this.right.t ? this.left.t > this.right.t
          : Math.abs(this.left.m) < Math.abs(this.right.m)
        if (keepLeft) this.right = null
        else this.left = null
      } else {
        // Lanes have a known width, so seeing both lines tells how high the phone is.
        const height = Math.min(2, Math.max(0.9, LANE_METRES / width))
        this.cameraHeight += (height - this.cameraHeight) * 0.03
      }
    }
  }

  private random(n: number): number {
    this.seed = (this.seed * 48271) % 2147483647
    return this.seed % n
  }
}

/** How far a point may lie from a line and still belong to it, in pixels. */
function near(y: number, horizon: number): number {
  return 1.2 + 0.03 * Math.max(0, y - horizon)
}

/** Least squares over the points close to a line. */
function refine(line: Line, points: Point[], horizon: number): Line {
  let n = 0
  let sx = 0
  let sy = 0
  let syy = 0
  let sxy = 0
  for (const { x, y } of points) {
    if (Math.abs(line.a + line.b * y - x) > near(y, horizon)) continue
    n++
    sx += x
    sy += y
    syy += y * y
    sxy += x * y
  }
  const d = n * syy - sy * sy
  if (n < 6 || d < 1) return line
  const b = (n * sxy - sx * sy) / d
  return { a: (sx - b * sy) / n, b, score: line.score }
}

/** The middle size of the values from `from` to `to`, so that a few extreme ones do not count. */
function usual(values: Float32Array, from: number, to: number): number {
  const some: number[] = []
  for (let i = from; i < to; i += 3) some.push(Math.abs(values[i]))
  return some.sort((a, b) => a - b)[some.length >> 1]
}

/**
 * Where the dashboard starts, as a fraction of the height: a band at the bottom, clearly darker than
 * the road. 0.95 when there is none.
 */
export function roadEnd({ data, width, height }: GreyPicture, horizon: number): number {
  const row = (y: number) => {
    const some: number[] = []
    for (let x = width >> 3; x < width - (width >> 3); x += 5) some.push(data[y * width + x])
    return some.sort((a, b) => a - b)[some.length >> 1]
  }
  const road: number[] = []
  for (let y = Math.round(horizon + height * 0.1); y < horizon + height * 0.28 && y < height; y += 3) road.push(row(y))
  const dark = 0.8 * road.sort((a, b) => a - b)[road.length >> 1]
  let end = height
  let darkRows = 0
  for (let y = height - 1, n = 1; y > horizon + height * 0.15; y -= 2, n++) {
    if (row(y) < dark) darkRows++
    else if (darkRows < 0.8 * n) break   // Light reflections may cross the dashboard.
    if (row(y) < dark && darkRows >= 0.8 * n) end = y
  }
  return height - end < height * 0.04 ? 0.95 : end / height - 0.02
}

/** Points that are brighter than the road on both sides, at the width a painted line has there. */
export function stripePoints(p: GreyPicture, horizon: number, floor = 0.95): Point[] {
  const { data, width, height } = p
  const points: Point[] = []
  const edge = new Float32Array(width)
  for (let y = Math.ceil(horizon + height * 0.05); y < height * floor; y += 2) {
    const stripe = (STRIPE_METRES / CAMERA_METRES) * (y - horizon)
    const d = Math.max(2, Math.round(1.3 * stripe + 1))
    const row = y * width
    for (let x = d + 1; x < width - d - 1; x++) {
      const at = (i: number) => data[row + i - 1] + 2 * data[row + i] + data[row + i + 1]
      edge[x] = (at(x) - Math.max(at(x - d), at(x + d))) / 4
    }
    const least = Math.max(7, 4 * usual(edge, d + 1, width - d - 1))
    const peaks: { x: number; v: number }[] = []
    for (let x = d + 1; x < width - d - 1; x++) {
      if (edge[x] < least) continue
      // The middle of the bright run, which is steadier than its brightest pixel.
      let end = x
      let best = edge[x]
      while (end + 1 < width - d - 1 && edge[end + 1] >= least) best = Math.max(best, edge[++end])
      if (end - x <= 2 * d) peaks.push({ x: (x + end) / 2, v: best })
      x = end
    }
    peaks.sort((a, b) => b.v - a.v)
    for (const { x } of peaks.slice(0, 10)) points.push({ x, y })
  }
  return points
}
