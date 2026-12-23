import type { Group, Track } from './tracker'

/** The rectangle a picture covers when fitted into an element, in CSS pixels. */
export class FittedPicture {
  readonly x: number
  readonly y: number
  readonly w: number
  readonly h: number

  constructor(boxW: number, boxH: number, picW: number, picH: number, fit: 'contain' | 'cover') {
    const s = Math[fit === 'cover' ? 'max' : 'min'](boxW / picW, boxH / picH)
    this.w = picW * s
    this.h = picH * s
    this.x = (boxW - this.w) / 2
    this.y = (boxH - this.h) / 2
  }

  /** Where a horizontal position in the element falls on the picture, from 0 to 1. */
  fraction(x: number): number {
    return Math.min(1, Math.max(0, (x - this.x) / this.w))
  }
}

const COLOURS: Record<Group, string> = {
  person: '#ffffff', vehicle: '#ffc400', animal: '#7fe3ff', sign: '#8df0a4',
}
const DANGER = '#ff4b33'

/** Draws a box and a name for each object. `scale` sizes the lines and text. */
export function drawTracks(ctx: CanvasRenderingContext2D, tracks: Track[], w: number, h: number, scale: number) {
  ctx.font = `700 ${14 * scale}px "Overpass Variable", system-ui, sans-serif`
  ctx.textBaseline = 'middle'
  ctx.lineJoin = 'round'
  for (const t of tracks) {
    const x = t.x * w
    const y = t.y * h
    const bw = t.w * w
    const bh = t.h * h
    const colour = t.danger ? DANGER : COLOURS[t.group]
    // A dark edge keeps the line visible on a bright, foggy picture.
    ctx.strokeStyle = 'rgba(0,0,0,.65)'
    ctx.lineWidth = (t.danger ? 7 : 4.5) * scale
    ctx.strokeRect(x, y, bw, bh)
    ctx.strokeStyle = colour
    ctx.lineWidth = (t.danger ? 4 : 2.25) * scale
    ctx.strokeRect(x, y, bw, bh)

    const text = t.danger ? `${t.label} closing in` : t.label
    const tw = ctx.measureText(text).width + 12 * scale
    const th = 22 * scale
    const tx = Math.max(0, Math.min(x - scale, w - tw))
    const ty = y - th >= 0 ? y - th : y
    ctx.fillStyle = colour
    ctx.fillRect(tx, ty, tw, th)
    ctx.fillStyle = t.danger ? '#fff' : '#14191b'
    ctx.fillText(text, tx + 6 * scale, ty + th / 2 + scale)
  }
}
