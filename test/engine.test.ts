import { describe, expect, it } from 'vitest'
import { chooseMode, measureFog } from '../src/engine/fog'
import { FittedPicture } from '../src/engine/overlay'
import { isNeutral, mixParams, PRESETS } from '../src/engine/presets'
import { timeToContact, Tracker, type Detection } from '../src/engine/tracker'
import { decode, INPUT_SIZE, toInput } from '../src/engine/yolox'

const car = (h: number, x = 0.4): Detection => ({ x, y: 0.5 - h / 2, w: 0.2, h, label: 'Car', group: 'vehicle', score: 0.8 })

/** A car approaching at constant speed: its height is proportional to 1 / (time left). */
function approach(tracker: Tracker, startSeconds: number, x?: number, every = 100) {
  let tracks = tracker.update([], 0)
  for (let ms = 0; ms <= 1800; ms += every) {
    const h = (0.2 * startSeconds) / (startSeconds - ms / 1000)
    const w = 0.7 * h
    tracks = tracker.update([{ ...car(h), w, x: (x ?? 0.5) - (x ? 0 : w / 2) }], ms)
  }
  return tracks
}

describe('closing warning', () => {
  it('estimates the time left within 15%', () => {
    const history = Array.from({ length: 11 }, (_, i) => ({ t: i * 100, h: 0.2 * 3 / (3 - i / 10) }))
    const left = timeToContact(history)!
    expect(left).toBeGreaterThan(2 * 0.85)
    expect(left).toBeLessThan(2 * 1.15)
  })
  it('warns about a car closing in straight ahead', () => {
    expect(approach(new Tracker(), 3)[0].danger).toBe(true)
  })
  it('still warns on a slow phone with two detections a second', () => {
    expect(approach(new Tracker(), 3.5, undefined, 450)[0].danger).toBe(true)
  })
  it('stays quiet when there is plenty of time', () => {
    expect(approach(new Tracker(), 12)[0].danger).toBe(false)
  })
  it('stays quiet for something off to the side', () => {
    expect(approach(new Tracker(), 3, 0.7)[0].danger).toBe(false)
  })
  it('stays quiet when a box only gets taller, as when a car is taken for a bus', () => {
    const tracker = new Tracker()
    for (let i = 0; i < 20; i++) {
      const tracks = tracker.update([car(0.2 + Math.min(8, Math.max(0, i - 8)) * 0.02)], i * 100)
      expect(tracks.some((t) => t.danger)).toBe(false)
    }
  })
  it('stays quiet at a steady distance, even when boxes jitter', () => {
    const tracker = new Tracker()
    for (let i = 0; i < 100; i++) {
      const tracks = tracker.update([car(0.3 * (1 + 0.04 * Math.sin(i * 2.4)))], i * 100)
      expect(tracks.some((t) => t.danger)).toBe(false)
    }
  })
})

describe('tracking', () => {
  it('waits for a second look at a doubtful detection and keeps one id', () => {
    const tracker = new Tracker()
    expect(tracker.update([{ ...car(0.3), score: 0.5 }], 0)).toHaveLength(0)
    const [a] = tracker.update([car(0.3)], 100)
    const [b] = tracker.update([car(0.3, 0.42)], 200)
    expect(b.id).toBe(a.id)
  })
  it('keeps one box on something that crosses fast', () => {
    const tracker = new Tracker()
    // Each time it is one whole box further, so the boxes never overlap.
    const ids = [0, 1, 2, 3, 4].map((i) => {
      const tracks = tracker.update([{ ...car(0.2, 0.1 + i * 0.16), w: 0.14 }], i * 250)
      expect(tracks).toHaveLength(1)
      return tracks[0].id
    })
    expect(new Set(ids).size).toBe(1)
  })
  it('shows a clear detection at once', () => {
    expect(new Tracker().update([car(0.3)], 0)).toHaveLength(1)
  })
  it('moves a box along between two detections', () => {
    const tracker = new Tracker()
    for (let t = 0; t <= 2000; t += 250) tracker.update([car(0.3, 0.1 + t / 10_000)], t)
    // 0.1 a second: at 2.2 s the car is at 0.32, though it was last seen at 0.3.
    expect(tracker.at(2200)[0].x).toBeCloseTo(0.32, 2)
    // It does not run away when the detector stops answering.
    expect(tracker.at(60_000)[0].x).toBeLessThan(0.36)
  })
  it('keeps an object through a short gap, then drops it', () => {
    const tracker = new Tracker()
    for (const t of [-200, -100, 0, 100]) tracker.update([car(0.3)], t)
    expect(tracker.update([], 200)).toHaveLength(1)
    for (const t of [300, 400, 500]) tracker.update([], t)
    expect(tracker.update([], 600)).toHaveLength(0)
  })
})

describe('fog meter', () => {
  const picture = (dark: number[], bright: number[]) =>
    new Uint8Array(dark.flatMap((d, i) => [d, bright[i], 0, 255]))
  const ramp = (from: number, to: number) => Array.from({ length: 200 }, (_, i) => from + ((to - from) * i) / 199)

  it('calls a contrasty scene clear and a flat grey one foggy', () => {
    const clear = measureFog(picture(ramp(5, 120), ramp(20, 230)), 20, 10)
    const foggy = measureFog(picture(ramp(150, 185), ramp(155, 190)), 20, 10)
    expect(chooseMode(clear, null)).toBe('off')
    expect(chooseMode(foggy, null)).toBe('dense')
  })
  it('picks night boost in the dark', () => {
    expect(chooseMode(measureFog(picture(ramp(0, 10), ramp(2, 40)), 20, 10), null)).toBe('night')
  })
})

describe('presets', () => {
  it('only treats Off as neutral', () => {
    expect(Object.entries(PRESETS).filter(([, p]) => isNeutral(p)).map(([id]) => id)).toEqual(['off'])
  })
  it('reaches the target when blending', () => {
    let p = PRESETS.off
    for (let i = 0; i < 200; i++) p = mixParams(p, PRESETS.dense, 0.2)
    expect(p).toEqual(PRESETS.dense)
  })
})

describe('detector input and output', () => {
  it('flips rows and orders channels blue, green, red', () => {
    const n = INPUT_SIZE
    const rgba = new Uint8Array(n * n * 4)
    rgba.set([10, 20, 30, 255], (n - 1) * n * 4)   // Last row in memory is the top of the picture.
    const out = toInput(rgba, n, n)
    expect([out[0], out[n * n], out[2 * n * n]]).toEqual([30, 20, 10])
  })
  it('decodes a box and merges a duplicate with another vehicle name', () => {
    const raw = new Float32Array((52 * 32 + 26 * 16 + 13 * 8) * 85)
    const put = (row: number, cls: number, score: number) => {
      raw.set([0.5, 0.5, Math.log(4), Math.log(4), 1], row * 85)
      raw[row * 85 + 5 + cls] = score
    }
    put(52 * 4 + 4, 9, 0.9)     // A traffic light, which gets no box.
    put(52 * 20 + 20, 2, 0.9)
    put(52 * 20 + 21, 7, 0.6)
    const found = decode(raw, { inputWidth: 416, inputHeight: 256, width: 416, height: 234 }, 0.35)
    expect(found).toHaveLength(1)
    expect(found[0]).toMatchObject({ label: 'Car', group: 'vehicle' })
    expect(found[0].x * 416).toBeCloseTo(148)
    expect(found[0].w * 416).toBeCloseTo(32)
  })
})

it('maps a touch to the picture when it is letterboxed', () => {
  const p = new FittedPicture(1000, 400, 1280, 720, 'contain')
  expect(p.fraction(500)).toBeCloseTo(0.5)
  expect(p.fraction(p.x)).toBe(0)
})
