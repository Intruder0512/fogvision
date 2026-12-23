import type { PresetId } from './presets'

export interface FogReading {
  /** Brightness of the fog itself, 0 to 1. */
  airlight: number
  /** Average brightness of the picture, 0 to 1. */
  brightness: number
  /** How much the fog hides, from 0 (clear) to 1 (very thick). An estimate, not a visibility range. */
  density: number
}

/**
 * Reads the 1/8-size statistics picture: red is the local dark channel, green the local brightness.
 * Fog lifts the darkest parts of the picture toward its own brightness, so what counts is how dark
 * the darkest tenth still is, compared with the brightest areas.
 */
export function measureFog(pixels: Uint8Array, w: number, h: number): FogReading {
  const dark = new Uint32Array(256)
  const bright = new Uint32Array(256)
  let sum = 0
  const n = w * h
  for (let i = 0; i < n; i++) {
    dark[pixels[i * 4]]++
    bright[pixels[i * 4 + 1]]++
    sum += pixels[i * 4 + 1]
  }
  const airlight = percentile(bright, n, 0.995) / 255
  const floor = percentile(dark, n, 0.1) / 255
  const middle = percentile(dark, n, 0.5) / 255
  const a = Math.max(airlight, 0.12)
  const veil = 0.6 * (floor / a) + 0.4 * (middle / a)
  return {
    airlight,
    brightness: sum / n / 255,
    density: Math.min(1, Math.max(0, (veil - 0.3) / 0.6)),
  }
}

function percentile(histogram: Uint32Array, total: number, q: number): number {
  let seen = 0
  for (let i = 0; i < 256; i++) {
    seen += histogram[i]
    if (seen >= total * q) return i
  }
  return 255
}

/** Picks a mode for the scene. `current` adds some stickiness so it does not flicker. */
export function chooseMode(fog: FogReading, current: PresetId | null): PresetId {
  const margin = (id: PresetId) => (current === id ? 0.05 : 0)
  if (fog.density > 0.55 - margin('dense')) return 'dense'
  if (fog.brightness < 0.17 + margin('night')) return 'night'
  if (fog.density > 0.22 - margin('light')) return 'light'
  return 'off'
}

export function fogLabel(density: number): string {
  if (density > 0.75) return 'Very thick fog'
  if (density > 0.55) return 'Thick fog'
  if (density > 0.22) return 'Light fog'
  return 'Clear'
}
