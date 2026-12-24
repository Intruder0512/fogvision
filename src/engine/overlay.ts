import { SPRITE_CELL, SPRITE_COLUMNS, type ShownSign } from './signs'
import type { Box, Group, Track } from './tracker'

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
  for (const t of tracks) {
    const label = t.danger ? `${t.label} closing in` : t.label
    drawBox(ctx, t, label, t.danger ? DANGER : COLOURS[t.group], t.danger, w, h, scale)
  }
}

/** Draws a box around each sign in view. The side panel names them, so the picture stays uncluttered. */
export function drawSignBoxes(ctx: CanvasRenderingContext2D, signs: ShownSign[], w: number, h: number, scale: number) {
  for (const s of signs) {
    if (s.box) drawBox(ctx, s.box, null, COLOURS.sign, false, w, h, scale)
  }
}

/** Draws the side panel into a saved picture or video: the signs, newest at the top. */
export function drawSignPanel(
  ctx: CanvasRenderingContext2D, sprite: HTMLImageElement, signs: ShownSign[], w: number, scale: number,
) {
  const size = 64 * scale
  signs.forEach(({ kind }, i) => {
    const x = w - size - 10 * scale
    const y = 10 * scale + i * (size + 8 * scale)
    ctx.fillStyle = 'rgba(0,0,0,.68)'
    ctx.fillRect(x - 4 * scale, y - 4 * scale, size + 8 * scale, size + 8 * scale)
    ctx.drawImage(
      sprite, (kind % SPRITE_COLUMNS) * SPRITE_CELL, Math.floor(kind / SPRITE_COLUMNS) * SPRITE_CELL,
      SPRITE_CELL, SPRITE_CELL, x, y, size, size,
    )
  })
}

function drawBox(
  ctx: CanvasRenderingContext2D, box: Box, text: string | null, colour: string, strong: boolean,
  w: number, h: number, scale: number,
) {
  ctx.font = `700 ${14 * scale}px "Overpass Variable", system-ui, sans-serif`
  ctx.textBaseline = 'middle'
  ctx.lineJoin = 'round'
  const x = box.x * w
  const y = box.y * h
  const bw = box.w * w
  const bh = box.h * h
  // A dark edge keeps the line visible on a bright, foggy picture.
  ctx.strokeStyle = 'rgba(0,0,0,.65)'
  ctx.lineWidth = (strong ? 7 : 4.5) * scale
  ctx.strokeRect(x, y, bw, bh)
  ctx.strokeStyle = colour
  ctx.lineWidth = (strong ? 4 : 2.25) * scale
  ctx.strokeRect(x, y, bw, bh)

  if (!text) return
  const tw = ctx.measureText(text).width + 12 * scale
  const th = 22 * scale
  const tx = Math.max(0, Math.min(x - scale, w - tw))
  const ty = y - th >= 0 ? y - th : y
  ctx.fillStyle = colour
  ctx.fillRect(tx, ty, tw, th)
  ctx.fillStyle = strong ? '#fff' : '#14191b'
  ctx.fillText(text, tx + 6 * scale, ty + th / 2 + scale)
}
