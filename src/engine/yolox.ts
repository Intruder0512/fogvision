import type { Box, Detection, Group } from './tracker'
import { iou } from './tracker'

/** The long side of the input. Both sides must be a multiple of `INPUT_STEP`. */
export const INPUT_SIZE = 416
export const INPUT_STEP = 32
const STRIDES = [8, 16, 32]
const VALUES = 85

/**
 * What gets a box, by COCO index: only what a car can hit. The rest is ignored.
 * Animals share one name, because the network often mixes them up, and it knows no buffalo or goat.
 */
const CLASSES: Record<number, [string, Group]> = {
  0: ['Person', 'person'], 1: ['Bicycle', 'vehicle'], 2: ['Car', 'vehicle'], 3: ['Motorcycle', 'vehicle'],
  5: ['Bus', 'vehicle'], 7: ['Truck', 'vehicle'], 15: ['Animal', 'animal'], 16: ['Animal', 'animal'],
  17: ['Animal', 'animal'], 18: ['Animal', 'animal'], 19: ['Animal', 'animal'], 20: ['Animal', 'animal'],
}

/** RGBA rows, bottom first, to the planar BGR 0-255 floats that YOLOX expects. */
export function toInput(rgba: Uint8Array, width: number, height: number): Float32Array<ArrayBuffer> {
  const n = width * height
  const out = new Float32Array(3 * n)
  for (let y = 0, o = 0; y < height; y++) {
    for (let x = 0, i = (height - 1 - y) * width * 4; x < width; x++, o++, i += 4) {
      out[o] = rgba[i + 2]
      out[o + n] = rgba[i + 1]
      out[o + 2 * n] = rgba[i]
    }
  }
  return out
}

/** True when the smaller box lies almost fully inside the other: usually a part of the same vehicle. */
function nested(a: Box, b: Box): boolean {
  const w = Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x)
  const h = Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y)
  return w > 0 && h > 0 && w * h > 0.9 * Math.min(a.w * a.h, b.w * b.h)
}

/** Sizes in input pixels: the whole input, and the picture inside it. */
export interface InputSizes {
  inputWidth: number
  inputHeight: number
  width: number
  height: number
}

/** Turns raw network output into boxes. */
export function decode(raw: Float32Array, { inputWidth, inputHeight, width, height }: InputSizes, minScore: number): Detection[] {
  const found: Detection[] = []
  let row = 0
  for (const stride of STRIDES) {
    for (let gy = 0; gy < inputHeight / stride; gy++) {
      for (let gx = 0; gx < inputWidth / stride; gx++, row++) {
        const i = row * VALUES
        const object = raw[i + 4]
        if (object < minScore) continue
        let best = -1
        let score = minScore
        for (const c in CLASSES) {
          const s = object * raw[i + 5 + Number(c)]
          if (s > score) {
            score = s
            best = Number(c)
          }
        }
        if (best < 0) continue
        const cx = (raw[i] + gx) * stride
        const cy = (raw[i + 1] + gy) * stride
        const w = Math.exp(raw[i + 2]) * stride
        const h = Math.exp(raw[i + 3]) * stride
        const x0 = Math.max(0, (cx - w / 2) / width)
        const y0 = Math.max(0, (cy - h / 2) / height)
        const x1 = Math.min(1, (cx + w / 2) / width)
        const y1 = Math.min(1, (cy + h / 2) / height)
        if (x1 <= x0 || y1 <= y0) continue
        const [label, group] = CLASSES[best]
        found.push({ x: x0, y: y0, w: x1 - x0, h: y1 - y0, label, group, score })
      }
    }
  }
  // Within a group, overlapping boxes are the same object: a car is not also a truck.
  found.sort((a, b) => b.score - a.score)
  const kept: Detection[] = []
  for (const d of found) {
    const repeated = (k: Detection) => k.group === d.group &&
      (iou(k, d) > 0.45 || (k.label === d.label && k.group === 'vehicle' && nested(k, d)))
    if (!kept.some(repeated)) kept.push(d)
  }
  return kept
}
