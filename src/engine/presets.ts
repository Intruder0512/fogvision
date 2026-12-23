/** Filter values. Names and numbers follow the original Fog Vision; `sat` is new. */
export interface Params {
  omega: number
  cgain: number
  flat: number
  expo: number
  gam: number
  sat: number
  nr: number
  dn: number
  edge: number
  mono: number
  toon: number
  levels: number
  ink: number
  abst: number
}

export type PresetId = 'light' | 'dense' | 'lane' | 'night' | 'toon' | 'off'
export type ModeId = PresetId | 'auto' | 'custom'

export interface ParamSpec {
  key: keyof Params
  name: string
  min: number
  max: number
  step: number
}

export const PARAM_SPECS: ParamSpec[] = [
  { key: 'omega', name: 'Haze removal', min: 0, max: 1, step: 0.01 },
  { key: 'cgain', name: 'Max contrast gain', min: 1, max: 10, step: 0.1 },
  { key: 'flat', name: 'Flatten brightness', min: 0, max: 1, step: 0.01 },
  { key: 'expo', name: 'Exposure', min: 0.5, max: 3, step: 0.01 },
  { key: 'gam', name: 'Gamma', min: 0.4, max: 1.6, step: 0.01 },
  { key: 'sat', name: 'Colour', min: 0, max: 2, step: 0.01 },
  { key: 'nr', name: 'Noise reduction over time', min: 0, max: 0.95, step: 0.01 },
  { key: 'dn', name: 'Noise smoothing', min: 0, max: 1, step: 0.01 },
  { key: 'edge', name: 'Lane and edge highlight', min: 0, max: 1, step: 0.01 },
  { key: 'mono', name: 'Black and white', min: 0, max: 1, step: 0.01 },
  { key: 'toon', name: 'Cartoon', min: 0, max: 1, step: 1 },
  { key: 'levels', name: 'Cartoon tones', min: 2, max: 10, step: 1 },
  { key: 'ink', name: 'Cartoon outlines', min: 0, max: 1, step: 0.01 },
  { key: 'abst', name: 'Cartoon smoothing', min: 0, max: 1, step: 0.01 },
]

const base = { sat: 1, edge: 0, mono: 0, toon: 0, levels: 5, ink: 0.9, abst: 0.55 }

export const PRESETS: Record<PresetId, Params> = {
  light: { ...base, omega: 0.6, cgain: 2.5, flat: 0.3, expo: 1.1, gam: 0.95, nr: 0.3, dn: 0.3 },
  dense: { ...base, omega: 0.88, cgain: 5, flat: 0.55, expo: 1.25, gam: 0.85, sat: 1.3, nr: 0.4, dn: 0.55 },
  lane: { ...base, omega: 0.88, cgain: 6, flat: 0.6, expo: 1.2, gam: 0.85, nr: 0.45, dn: 0.65, edge: 0.85, mono: 1 },
  night: { ...base, omega: 0.3, cgain: 3, flat: 0.7, expo: 1.8, gam: 0.7, nr: 0.5, dn: 0.7 },
  toon: { ...base, omega: 0.88, cgain: 4, flat: 0.6, expo: 1.2, gam: 0.85, nr: 0.6, dn: 0.6, edge: 0.75, toon: 1 },
  off: { ...base, omega: 0, cgain: 1, flat: 0, expo: 1, gam: 1, nr: 0, dn: 0 },
}

/** True when the filter would leave the picture as it is, so the raw frame can be shown. */
export function isNeutral(p: Params): boolean {
  return p.omega < 0.005 && p.cgain < 1.005 && p.flat < 0.005 && p.edge < 0.005 && p.mono < 0.005 &&
    p.toon < 0.5 && Math.abs(p.expo - 1) < 0.005 && Math.abs(p.gam - 1) < 0.005 &&
    Math.abs(p.sat - 1) < 0.005 && p.nr < 0.005 && p.dn < 0.005
}

/** Moves a fraction `k` of the way from a to b. Whole-number values switch at once. */
export function mixParams(a: Params, b: Params, k: number): Params {
  const out = { ...b }
  for (const { key, step } of PARAM_SPECS) {
    if (step < 1 && Math.abs(b[key] - a[key]) > step / 2) out[key] = a[key] + (b[key] - a[key]) * k
  }
  return out
}
