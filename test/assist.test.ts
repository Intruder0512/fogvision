import { describe, expect, it } from 'vitest'
import { DriveAssist, estimateDistance, horizonAt, isOwnCar, roundDistance, type AssistInput, type AssistOptions } from '../src/engine/assist'
import { LaneFinder, type GreyPicture, type Lanes } from '../src/engine/lanes'
import { StillMeter } from '../src/engine/still'
import type { Track } from '../src/engine/tracker'

const ASPECT = 16 / 9
const ALL: AssistOptions = { drift: true, gap: true, moved: true, distanceScale: 1 }

/** A car seen from behind at a distance, `sideways` metres to the right of the camera. */
function car(metres: number, sideways = 0, id = 1): Track {
  const focal = 0.78 * ASPECT
  const w = (focal * 1.7) / metres / ASPECT
  const h = (focal * 1.5) / metres
  const x = 0.5 + (focal * sideways) / metres / ASPECT
  return {
    id, x: x - w / 2, w, h, y: 0.5 + (focal * 1.3) / metres - h, label: 'Car', group: 'vehicle', score: 0.9,
    contact: null, danger: false,
  }
}

const input = (part: Partial<AssistInput>): AssistInput =>
  ({ tracks: [], lanes: null, speed: null, aspect: ASPECT, zoom: 1, now: 0, ...part })

const lane = (leftMetres: number, rightMetres: number): Lanes => ({
  x: 0.5, y: 0.5, aspect: ASPECT, left: -leftMetres / 1.3, right: rightMetres / 1.3, leftMetres, rightMetres,
  floor: 0.95,
})

describe('distance', () => {
  it('follows from the size in the picture, also upright and zoomed in', () => {
    expect(estimateDistance(car(20), ASPECT, 1)).toBeCloseTo(20)
    expect(estimateDistance(car(20), ASPECT, 2)).toBeCloseTo(40)
    const upright = { ...car(20), w: (0.78 * 1.7) / 20 / (9 / 16), h: (0.78 * 1.5) / 20 }
    expect(estimateDistance(upright, 9 / 16, 1)).toBeCloseTo(20)
  })
  it('uses the height for a car seen from the side', () => {
    const side = { ...car(20), w: car(20).w * 2.5, x: 0.3 }
    expect(estimateDistance(side, ASPECT, 1)).toBeCloseTo(20)
  })
  it('still works for a van so close that the edges cut it off', () => {
    const near = { ...car(3), x: 0, w: 0.52, y: 0.3, h: 0.7 }
    expect(estimateDistance(near, ASPECT, 1)).toBeLessThan(3)
  })
  it('is shown roughly', () => {
    expect([3.2, 12.9, 48, 90].map(roundDistance)).toEqual(['3 m', '15 m', '50 m', 'over 60 m'])
  })
})

describe('vehicle in front', () => {
  const leadOf = (tracks: Track[], lanes: Lanes | null = null) =>
    new DriveAssist().update(input({ tracks, lanes }), ALL).lead?.id ?? null

  it('is the nearest one in the path, not the one in the next lane', () => {
    expect(leadOf([car(12, 3.5, 1), car(30, 0, 2), car(50, 0.3, 3)])).toBe(2)
    expect(leadOf([car(12, 3.5, 1)])).toBeNull()
  })
  it('uses the lane lines when both are seen', () => {
    expect(leadOf([car(25, 1.4, 1)], lane(1.7, 1.8))).toBe(1)
    expect(leadOf([car(25, 1.6, 1)], lane(2.4, 1.1))).toBeNull()
  })
  it('ignores people and animals', () => {
    expect(leadOf([{ ...car(9), group: 'animal', label: 'Cow' }])).toBeNull()
  })
  it('tells the own dashboard from a vehicle, also when the camera is tilted', () => {
    const level = horizonAt(0, ASPECT, 1)
    // Boxes the detector gave for an instrument hood and a windscreen edge in a real recording.
    expect(isOwnCar({ x: 0.14, y: 0.73, w: 0.4, h: 0.27 }, level)).toBe(true)
    expect(isOwnCar({ x: 0, y: 0.45, w: 1, h: 0.55 }, level)).toBe(true)
    expect(isOwnCar({ x: 0.75, y: 0.49, w: 0.25, h: 0.36 }, level)).toBe(false)
    for (const tilt of [-10, 0, 10]) {
      const horizon = horizonAt(tilt, ASPECT, 1)
      // A car whose wheels are just below the picture.
      expect(isOwnCar({ x: 0.3, y: horizon - 0.05, w: 0.4, h: 1.05 - horizon }, horizon)).toBe(false)
    }
  })
})

describe('safe gap', () => {
  const run = (metres: number, kmh: number, ms: number) => {
    const a = new DriveAssist()
    let lead = null
    for (let t = 0; t <= ms; t += 200) lead = a.update(input({ tracks: [car(metres)], speed: kmh / 3.6, now: t }), ALL).lead
    return lead!
  }
  it('is distance over speed', () => expect(run(30, 54, 0).gap).toBeCloseTo(2))
  it('warns only when it stays under two seconds', () => {
    expect(run(20, 60, 1000).close).toBe(0)
    expect(run(20, 60, 2000).close).toBe(1)
    expect(run(12, 60, 2000).close).toBe(2)
    expect(run(50, 60, 4000).close).toBe(0)
  })
  it('is quiet in slow traffic', () => expect(run(4, 12, 5000)).toMatchObject({ gap: null, close: 0 }))
})

describe('rolling up to someone', () => {
  const run = (metres: (s: number) => number, kmh: number | null, still: boolean | null = false) => {
    const a = new DriveAssist()
    let most = 0
    for (let t = 0; t <= 6000; t += 100) {
      const { lead } = a.update(input({ tracks: [car(metres(t / 1000))], speed: kmh === null ? null : kmh / 3.6, still, now: t }), ALL)
      most = Math.max(most, lead!.close)
    }
    return most
  }
  it('warns in slow traffic only while getting nearer', () => {
    expect(run((s) => 9 - s, 8)).toBe(1)
    expect(run((s) => 8 - s, 8)).toBe(2)
    expect(run(() => 2.5, 8)).toBe(0)
  })
  it('works without a speed, but not when the car stands still', () => {
    expect(run((s) => 11 - s, null)).toBe(2)
    expect(run((s) => 11 - s, null, true)).toBe(0)
  })
})

describe('lane drift', () => {
  const run = (left: (s: number) => number, kmh: number | null = 60) => {
    const a = new DriveAssist()
    const seen: string[] = []
    for (let t = 0; t <= 6000; t += 100) {
      const l = left(t / 1000)
      const { drift } = a.update(input({ lanes: lane(l, 3.5 - l), speed: kmh === null ? null : kmh / 3.6, now: t }), ALL)
      if (drift && seen.at(-1) !== drift) seen.push(drift)
    }
    return seen
  }
  it('warns on the side the car drifts to', () => {
    expect(run((s) => 1.75 - 0.4 * s)).toEqual(['left'])
    expect(run((s) => 1.75 + 0.4 * s)).toEqual(['right'])
  })
  it('stays quiet when weaving a little, or holding close to a line', () => {
    expect(run((s) => 1.75 + 0.4 * Math.sin(s))).toEqual([])
    expect(run(() => 0.7)).toEqual([])
  })
  it('stays quiet at low speed', () => expect(run((s) => 1.75 - 0.4 * s, 20)).toEqual([]))
})

describe('vehicle in front has moved', () => {
  const run = (metres: (s: number) => number, speed: number | null = 0, still: boolean | null = null) => {
    const a = new DriveAssist()
    for (let t = 0; t <= 12_000; t += 200) {
      if (a.update(input({ tracks: [car(metres(t / 1000))], speed, still, now: t }), ALL).moved) return t / 1000
    }
    return null
  }
  it('notices when it drives off', () => {
    const at = run((s) => 4 + Math.max(0, s - 6) * 1.5)
    expect(at).toBeGreaterThan(6)
    expect(at).toBeLessThan(9)
  })
  it('works without location when the picture stands still', () => {
    const drivesOff = (s: number) => 4 + Math.max(0, s - 6) * 1.5
    expect(run(drivesOff, null, true)).toBeGreaterThan(6)
    expect(run(drivesOff, null, false)).toBeNull()
  })
  it('ignores jitter, moving traffic and an unknown speed', () => {
    expect(run((s) => 4 + 0.3 * Math.sin(s * 5))).toBeNull()
    expect(run((s) => 4 + s, 5)).toBeNull()
    expect(run((s) => 4 + Math.max(0, s - 6) * 1.5, null)).toBeNull()
  })
})

describe('lane finder', () => {
  /** A dashed line on the left and a solid one on the right, as a camera 1.3 m up sees them. */
  function road(left: number, right: number, travelled: number): GreyPicture {
    const width = 480
    const height = 270
    const focal = 0.78 * width
    const data = new Uint8Array(width * height).fill(90)
    for (let y = 136; y < height; y++) {
      const z = (focal * 1.3) / (y - 130)
      for (let x = 0; x < width; x++) {
        const at = ((x - 240) * z) / focal
        const dash = (z + travelled) % 9 < 3 && Math.abs(at + left) < 0.075
        if (dash || Math.abs(at - right) < 0.075) data[y * width + x] = 200
      }
    }
    return { data, width, height }
  }
  it('measures how far away both lines are', () => {
    const f = new LaneFinder()
    let l: Lanes | null = null
    for (let t = 0; t < 3000; t += 100) l = f.update(road(1.6, 1.9, t * 0.015), t)
    expect(l!.leftMetres).toBeCloseTo(1.6, 0)
    expect(l!.rightMetres).toBeCloseTo(1.9, 0)
    expect(Math.abs(l!.leftMetres! - 1.6)).toBeLessThan(0.15)
    expect(l!.y * 270).toBeGreaterThan(120)
    expect(l!.y * 270).toBeLessThan(140)
  })
  it('finds nothing on an empty road', () => {
    const f = new LaneFinder()
    for (let t = 0; t < 2000; t += 100) {
      expect(f.update({ data: new Uint8Array(480 * 270).fill(90), width: 480, height: 270 }, t)).toBeNull()
    }
  })
})

it('does not take the edge of the dashboard for a lane line', () => {
  const width = 480
  const height = 270
  const data = new Uint8Array(width * height).fill(90)
  // Two bright edges on the instrument hood, below 75% of the picture.
  for (let y = Math.ceil(height * 0.75); y < height; y++) {
    for (const x of [240 - (y - 130) * 0.8, 240 + (y - 130) * 0.8]) data.fill(230, y * width + Math.round(x) - 3, y * width + Math.round(x) + 3)
  }
  const search = (floor?: number) => {
    const finder = new LaneFinder()
    let lanes = null
    for (let t = 0; t < 3000; t += 100) lanes = finder.update({ data, width, height }, t, floor)
    return lanes
  }
  expect(search()).not.toBeNull()
  expect(search(0.73)).toBeNull()
})

describe('standing still', () => {
  const run = (shift: (i: number) => number) => {
    const meter = new StillMeter()
    let still = null
    for (let i = 0; i < 12; i++) {
      const data = new Uint8Array(480 * 270)
      for (let y = 0; y < 270; y++) {
        for (let x = 0; x < 480; x++) {
          const at = x + shift(i)
          data[y * 480 + x] = 120 + 50 * Math.sin(at / 9) * Math.cos(y / 11) + 25 * Math.sin(at / 31) + ((x * 7 + y * 13 + i * 5) % 7)
        }
      }
      still = meter.update({ data, width: 480, height: 270 }, i * 100, [], 0.8)
    }
    return still
  }
  it('is seen through noise and a shaking phone', () => expect(run((i) => i % 2)).toBe(true))
  it('is not claimed while the view moves', () => expect(run((i) => i * 4)).toBe(false))
})
