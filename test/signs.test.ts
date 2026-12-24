import { describe, expect, it } from 'vitest'
import { findBoxes, findInput, flipRows, readInput, readSigns } from '../src/engine/signnet'
import { SIGN_KINDS, SignMemory, type SignSighting } from '../src/engine/signs'

const kindOf = (id: string) => SIGN_KINDS.findIndex((s) => s.id === id)
const see = (id: string, x = 0.5, score = 0.9, size = 0.05): SignSighting =>
  ({ kind: kindOf(id), x, y: 0.3, w: size, h: size, score })
const names = (shown: { kind: number }[]) => shown.map((s) => SIGN_KINDS[s.kind].id)

describe('sign memory', () => {
  it('needs more than one look before showing a sign', () => {
    const m = new SignMemory()
    expect(m.update([see('school')], 0)).toHaveLength(0)
    expect(names(m.update([see('school', 0.52)], 250))).toEqual(['school'])
  })
  it('stays quiet when looks disagree', () => {
    const m = new SignMemory()
    m.update([see('speed-30')], 0)
    m.update([see('speed-80')], 250)
    expect(m.update([see('speed-30')], 500)).toHaveLength(0)
  })
  it('follows a small sign that moves by more than its own size', () => {
    const m = new SignMemory()
    m.update([see('stop', 0.6, 0.9, 0.02)], 0)
    expect(names(m.update([see('stop', 0.625, 0.9, 0.022)], 250))).toEqual(['stop'])
  })
  it('keeps a sign after it is passed, without a box, then drops it', () => {
    const m = new SignMemory()
    m.update([see('school')], 0)
    m.update([see('school')], 250)
    const after = m.update([], 3000)
    expect(names(after)).toEqual(['school'])
    expect(after[0].box).toBeNull()
    expect(m.update([], 13_000)).toHaveLength(0)
  })
  it('replaces the old speed limit and keeps the new one longer', () => {
    const m = new SignMemory()
    for (const t of [0, 250]) m.update([see('speed-80', 0.2)], t)
    for (const t of [2000, 2250]) m.update([see('speed-40', 0.8)], t)
    expect(names(m.update([], 30_000))).toEqual(['speed-40'])
    expect(m.update([], 70_000)).toHaveLength(0)
  })
  it('shows the newest four', () => {
    const m = new SignMemory()
    const ids = ['stop', 'school', 'cattle', 'danger', 'no-horn']
    ids.forEach((id, i) => [0, 250].forEach((t) => m.update([see(id, 0.1 + i * 0.18)], i * 1500 + t)))
    expect(names(m.update([], 7000))).toEqual(['no-horn', 'danger', 'cattle', 'school'])
  })
  it('shows a sign in a photo at once', () => {
    expect(names(new SignMemory().update([see('give-way')], 0, true))).toEqual(['give-way'])
  })
})

describe('sign networks', () => {
  it('flips the picture and orders colours blue, green, red', () => {
    const p = flipRows(new Uint8Array([0, 0, 0, 255, 255, 127, 0, 255]), 1, 2)
    expect([...p.data.slice(0, 3)]).toEqual([255, 127, 0])
    const { values, width, height } = findInput(p)
    expect([width, height]).toEqual([32, 32])
    expect(values[0]).toBeCloseTo(-1)
    expect(values[2]).toBeCloseTo(1)
  })
  it('turns a peak into a box in full-size pixels', () => {
    const out = new Float32Array(40 * 24 * 5).fill(-9)
    out.set([3, 0.5, 0.5, Math.log(5), Math.log(6)], (10 * 40 + 20) * 5)
    out.set([1, 0.5, 0.5, Math.log(5), Math.log(6)], (10 * 40 + 21) * 5)
    const boxes = findBoxes(out, 40, 24, 0.5)
    expect(boxes).toHaveLength(1)
    expect(boxes[0]).toMatchObject({ w: expect.closeTo(40), h: expect.closeTo(48) })
    expect(boxes[0].x).toBeCloseTo(144)
    expect(boxes[0].y).toBeCloseTo(60)
  })
  it('drops unknown and unsure signs', () => {
    const n = SIGN_KINDS.length + 1
    const out = new Float32Array(n * 3)
    out[kindOf('school')] = 12
    out[n + n - 1] = 12   // The class for "not a known sign".
    const box = { x: 10, y: 10, w: 20, h: 20, score: 1 }
    const p = { data: new Uint8Array(100 * 100 * 4), width: 100, height: 100 }
    const boxes = [box, box, box]
    expect(names(readSigns(out, readInput(p, boxes), boxes, p, false))).toEqual(['school'])
  })
  it('only accepts "No entry" when it is red with a pale bar', () => {
    const out = new Float32Array(SIGN_KINDS.length + 1)
    out[kindOf('no-entry')] = 12
    const box = { x: 5, y: 5, w: 40, h: 40, score: 1 }
    const hazy = (c: number[], fog: number) => c.map((v) => v * (1 - fog) + 185 * fog)
    const paint = (bar: number[], fog = 0) => {
      const p = { data: new Uint8Array(50 * 50 * 4), width: 50, height: 50 }
      for (let y = 0; y < 50; y++) {
        for (let x = 0; x < 50; x++) p.data.set(Math.abs(y - 25) < 5 && Math.abs(x - 25) < 13 ? hazy(bar, fog) : hazy([200, 30, 30], fog), (y * 50 + x) * 4)
      }
      return p
    }
    const read = (bar: number[], fog = 0) => {
      const p = paint(bar, fog)
      return names(readSigns(out, readInput(p, [box]), [box], p, false))
    }
    expect(read([240, 240, 240])).toEqual(['no-entry'])
    expect(read([240, 240, 240], 0.8)).toEqual(['no-entry'])
    expect(read([20, 40, 150])).toEqual([])
    expect(read([200, 30, 30])).toEqual([])
  })
})
