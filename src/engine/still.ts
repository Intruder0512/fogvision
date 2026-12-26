/*
 * Tells from the picture whether the car is standing still. It works without location, and at once,
 * where the phone's speed reading arrives a few seconds late.
 */
import type { GreyPicture } from './lanes'
import type { Box } from './tracker'

/** Averages over blocks this wide hide the engine's shaking and the camera's noise. */
const BLOCK = 24
/** Pictures this far apart are compared. */
const APART_MS = 450
/** A block changed when its brightness differs by more than this, out of 255. */
const CHANGED = 6
/** Blocks plainer than this, such as sky and tar, look the same whether the car moves or not. */
const PLAIN = 9

export class StillMeter {
  private past: { t: number; means: Float32Array; rough: Float32Array }[] = []

  reset() {
    this.past = []
  }

  /** `boxes` are the vehicles and people, which may move on their own. Null when it cannot be told. */
  update(p: GreyPicture, now: number, boxes: Box[], floor: number): boolean | null {
    const across = Math.floor(p.width / BLOCK)
    const down = Math.floor(p.height / BLOCK)
    const means = new Float32Array(across * down)
    const rough = new Float32Array(across * down)
    for (let i = 0; i < means.length; i++) {
      const x0 = (i % across) * BLOCK
      const y0 = Math.floor(i / across) * BLOCK
      let sum = 0
      let squares = 0
      for (let y = y0; y < y0 + BLOCK; y += 2) {
        for (let x = x0; x < x0 + BLOCK; x += 2) {
          const v = p.data[y * p.width + x]
          sum += v
          squares += v * v
        }
      }
      const n = (BLOCK / 2) ** 2
      means[i] = sum / n
      rough[i] = Math.sqrt(Math.max(0, squares / n - means[i] ** 2))
    }
    this.past = this.past.filter((q) => now - q.t < 1500 && q.t < now && q.means.length === means.length)
    let before = null
    for (const q of this.past) if (now - q.t >= APART_MS) before = q
    this.past.push({ t: now, means, rough })
    if (!before) return null

    const changes: number[] = []
    for (let i = 0; i < means.length; i++) {
      const x = ((i % across) + 0.5) * BLOCK / p.width
      const y = (Math.floor(i / across) + 0.5) * BLOCK / p.height
      if (y > floor || Math.max(rough[i], before.rough[i]) < PLAIN) continue
      const room = 0.04
      if (boxes.some((b) => x > b.x - room && x < b.x + b.w + room && y > b.y - room && y < b.y + b.h + room)) continue
      changes.push(means[i] - before.means[i])
    }
    if (changes.length < 12) return null
    // When the camera changes its exposure, every block changes by about the same.
    const all = [...changes].sort((a, b) => a - b)[changes.length >> 1]
    return changes.filter((c) => Math.abs(c - all) > CHANGED).length < 0.12 * changes.length
  }
}
