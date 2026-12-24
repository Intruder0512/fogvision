/*
 * Input and output of the two sign networks. They were trained on pictures in blue, green, red
 * order with values from -1 to 1. See training/ for how they were made.
 */
import { SIGN_KINDS, type SignSighting } from './signs'

/** An RGBA picture with its top row first. */
export interface Picture {
  data: Uint8Array
  width: number
  height: number
}

interface PixelBox {
  x: number
  y: number
  w: number
  h: number
  score: number
}

const FIND_SIDE = 640
const STRIDE = 4
export const READ_SIZE = 48
const MIN_FIND = 0.35
const MIN_READ = 0.8
const MAX_SIGNS = 6

export function flipRows(data: Uint8Array, width: number, height: number): Picture {
  const row = width * 4
  const out = new Uint8Array(data.length)
  for (let y = 0; y < height; y++) out.set(data.subarray((height - 1 - y) * row, (height - y) * row), y * row)
  return { data: out, width, height }
}

/** Shrinks the picture for the finding network. Sides are padded to a multiple of 32. */
export function findInput(p: Picture) {
  const scale = Math.min(1, FIND_SIDE / Math.max(p.width, p.height))
  const w = Math.max(1, Math.round(p.width * scale))
  const h = Math.max(1, Math.round(p.height * scale))
  const width = Math.ceil(w / 32) * 32
  const height = Math.ceil(h / 32) * 32
  const values = new Float32Array(width * height * 3)
  for (let y = 0; y < h; y++) {
    const y0 = Math.floor((y * p.height) / h)
    const y1 = Math.max(y0 + 1, Math.floor(((y + 1) * p.height) / h))
    for (let x = 0; x < w; x++) {
      const x0 = Math.floor((x * p.width) / w)
      const x1 = Math.max(x0 + 1, Math.floor(((x + 1) * p.width) / w))
      let r = 0
      let g = 0
      let b = 0
      for (let sy = y0; sy < y1; sy++) {
        for (let sx = x0, i = (sy * p.width + x0) * 4; sx < x1; sx++, i += 4) {
          r += p.data[i]
          g += p.data[i + 1]
          b += p.data[i + 2]
        }
      }
      const k = 1 / ((x1 - x0) * (y1 - y0) * 127.5)
      const o = (y * width + x) * 3
      values[o] = b * k - 1
      values[o + 1] = g * k - 1
      values[o + 2] = r * k - 1
    }
  }
  return { values, width, height, scale: w / p.width }
}

/** Reads the finding network's output: per cell a score, a centre offset and a size. */
export function findBoxes(out: Float32Array, cols: number, rows: number, scale: number): PixelBox[] {
  const found: PixelBox[] = []
  const at = (x: number, y: number) => out[(y * cols + x) * 5]
  const least = Math.log(MIN_FIND / (1 - MIN_FIND))
  for (let y = 0; y < rows; y++) {
    for (let x = 0; x < cols; x++) {
      const v = at(x, y)
      if (v < least) continue
      let peak = true
      for (let dy = -1; dy <= 1 && peak; dy++) {
        for (let dx = -1; dx <= 1; dx++) {
          const nx = x + dx
          const ny = y + dy
          if (nx >= 0 && ny >= 0 && nx < cols && ny < rows && at(nx, ny) > v) peak = false
        }
      }
      if (!peak) continue
      const i = (y * cols + x) * 5
      const w = (Math.exp(Math.min(5, out[i + 3])) * STRIDE) / scale
      const h = (Math.exp(Math.min(5, out[i + 4])) * STRIDE) / scale
      found.push({
        x: ((x + out[i + 1]) * STRIDE) / scale - w / 2, y: ((y + out[i + 2]) * STRIDE) / scale - h / 2, w, h,
        score: 1 / (1 + Math.exp(-v)),
      })
    }
  }
  found.sort((a, b) => b.score - a.score)
  const kept: PixelBox[] = []
  for (const f of found) {
    const overlaps = kept.some((k) => {
      const w = Math.min(k.x + k.w, f.x + f.w) - Math.max(k.x, f.x)
      const h = Math.min(k.y + k.h, f.y + f.h) - Math.max(k.y, f.y)
      return w > 0 && h > 0 && w * h > 0.4 * Math.min(k.w * k.h, f.w * f.h)
    })
    if (!overlaps) kept.push(f)
    if (kept.length === MAX_SIGNS) break
  }
  return kept
}

/** Cuts each box out of the full-size picture, a little larger than the box, for the reading network. */
export function readInput(p: Picture, boxes: PixelBox[]): Float32Array<ArrayBuffer> {
  const n = READ_SIZE
  const values = new Float32Array(boxes.length * n * n * 3)
  let o = 0
  for (const b of boxes) {
    const side = 1.2 * Math.max(b.w, b.h)
    const step = side / n
    const left = b.x + b.w / 2 - side / 2
    const top = b.y + b.h / 2 - side / 2
    // Several samples per pixel when shrinking, so fine lines do not break up.
    const many = Math.max(1, Math.ceil(step))
    for (let y = 0; y < n; y++) {
      for (let x = 0; x < n; x++, o += 3) {
        const sum = [0, 0, 0]
        for (let j = 0; j < many; j++) {
          for (let i = 0; i < many; i++) {
            sample(p, left + (x + (i + 0.5) / many) * step - 0.5, top + (y + (j + 0.5) / many) * step - 0.5, sum)
          }
        }
        const k = 1 / (many * many * 127.5)
        values[o] = sum[2] * k - 1
        values[o + 1] = sum[1] * k - 1
        values[o + 2] = sum[0] * k - 1
      }
    }
  }
  return values
}

function sample(p: Picture, x: number, y: number, sum: number[]) {
  const cx = Math.min(p.width - 1, Math.max(0, x))
  const cy = Math.min(p.height - 1, Math.max(0, y))
  const x0 = Math.floor(cx)
  const y0 = Math.floor(cy)
  const x1 = Math.min(p.width - 1, x0 + 1)
  const y1 = Math.min(p.height - 1, y0 + 1)
  const fx = cx - x0
  const fy = cy - y0
  const a = (y0 * p.width + x0) * 4
  const b = (y0 * p.width + x1) * 4
  const c = (y1 * p.width + x0) * 4
  const d = (y1 * p.width + x1) * 4
  for (let k = 0; k < 3; k++) {
    sum[k] += (p.data[a + k] * (1 - fx) + p.data[b + k] * fx) * (1 - fy) +
      (p.data[c + k] * (1 - fx) + p.data[d + k] * fx) * fy
  }
}

/**
 * A second opinion from plain colour, for the signs that are easily confused with other things:
 * truck lamps and petrol station logos look like "No entry" to the network. `at` gives the blue,
 * green and red around a point of the 48 x 48 cut-out, from 0 to 2.
 *
 * Fog fades a sign's colour and its contrast by the same amount. So colour is compared with the
 * contrast between the sign's white parts and its background, not with a fixed limit. The fog filter
 * brings back the contrast but not much of the colour, so a cleared picture needs less.
 */
function coloursFit(kind: number, cleared: boolean, at: (x: number, y: number) => number[]): boolean {
  const { id, group } = SIGN_KINDS[kind]
  if (id !== 'no-entry' && id !== 'stop' && group !== 'must') return true
  const light = ([b, g, r]: number[]) => 0.114 * b + 0.587 * g + 0.299 * r
  const points = id === 'no-entry' ? [[24, 10], [24, 38], [9, 18], [39, 18]]
    : id === 'stop' ? [[24, 9], [24, 39], [10, 14], [38, 14], [12, 36], [36, 36]]
      : [[12, 12], [36, 12], [12, 36], [36, 36], [24, 7], [24, 41]]
  const field = points.map(([x, y]) => at(x, y))
  const background = field.reduce((sum, c) => sum + light(c), 0) / field.length

  let white = 0
  if (id === 'no-entry') {
    white = light(at(24, 24))
  } else {
    for (let y = 14; y <= 34; y += 4) for (let x = 10; x <= 38; x += 4) white = Math.max(white, light(at(x, y)))
  }
  const contrast = white - background
  if (contrast < 0.05) return false
  const enough = (cleared ? 0.08 : 0.25) * contrast
  if (group === 'must') {
    return field.reduce((sum, [b, , r]) => sum + b - r, 0) / field.length > enough
  }
  const red = field.filter(([b, g, r]) => r - Math.max(b, g) > enough).length
  if (id === 'stop') return red >= 5
  const [b, , r] = at(24, 24)
  return red === 4 && b - r < enough
}

/** Names each box. The last class means "not a sign I know", and unsure answers are dropped. */
export function readSigns(
  out: Float32Array, crops: Float32Array, boxes: PixelBox[], p: Picture, cleared: boolean,
): SignSighting[] {
  const classes = out.length / boxes.length
  const signs: SignSighting[] = []
  boxes.forEach((b, i) => {
    const row = out.subarray(i * classes, (i + 1) * classes)
    const top = Math.max(...row)
    let total = 0
    for (const v of row) total += Math.exp(v - top)
    const kind = row.indexOf(top)
    if (kind === classes - 1 || 1 / total < MIN_READ) return
    const fits = coloursFit(kind, cleared, (x, y) => {
      const sum = [0, 0, 0]
      for (let dy = -2; dy <= 2; dy++) {
        for (let dx = -2; dx <= 2; dx++) {
          const o = ((i * READ_SIZE + y + dy) * READ_SIZE + x + dx) * 3
          for (let c = 0; c < 3; c++) sum[c] += (crops[o + c] + 1) / 25
        }
      }
      return sum
    })
    if (!fits) return
    signs.push({ kind, score: 1 / total, x: b.x / p.width, y: b.y / p.height, w: b.w / p.width, h: b.h / p.height })
  })
  return signs
}
