import { PARAM_SPECS, PRESETS, type ModeId, type Params } from './engine/presets'
import type { AssistOptions } from './engine/assist'
import type { ModelId } from './engine/detector'

export interface Settings {
  mode: ModeId
  custom: Params
  split: number
  detect: boolean
  model: ModelId
  sound: boolean
  signs: boolean
  assist: boolean
  assistOptions: AssistOptions
}

// The app's first name. Kept, so people do not lose their settings.
const KEY = 'fogvision.settings.v1'
const DEFAULTS: Settings = {
  mode: 'auto', custom: PRESETS.dense, split: 0.5, detect: true, model: 'fast', sound: true, signs: true,
  assist: true, assistOptions: { drift: true, gap: true, moved: true, distanceScale: 1 },
}

export function loadSettings(): Settings {
  try {
    const saved = JSON.parse(localStorage.getItem(KEY) ?? 'null') as Partial<Settings> | null
    if (!saved || typeof saved !== 'object') return DEFAULTS
    const custom = { ...DEFAULTS.custom }
    for (const { key, min, max } of PARAM_SPECS) {
      const v = saved.custom?.[key]
      if (typeof v === 'number' && v >= min && v <= max) custom[key] = v
    }
    const mode = saved.mode && (saved.mode in PRESETS || saved.mode === 'auto' || saved.mode === 'custom')
      ? saved.mode : DEFAULTS.mode
    return {
      mode, custom,
      split: typeof saved.split === 'number' ? Math.min(1, Math.max(0, saved.split)) : DEFAULTS.split,
      detect: saved.detect ?? DEFAULTS.detect,
      model: saved.model === 'accurate' ? 'accurate' : 'fast',
      sound: saved.sound ?? DEFAULTS.sound,
      signs: saved.signs ?? DEFAULTS.signs,
      assist: saved.assist ?? DEFAULTS.assist,
      assistOptions: { ...DEFAULTS.assistOptions, ...saved.assistOptions },
    }
  } catch {
    return DEFAULTS   // Storage can be blocked; the app works without it.
  }
}

export function saveSettings(s: Settings) {
  try {
    localStorage.setItem(KEY, JSON.stringify(s))
  } catch {
    // Nothing to do: the settings last until the page closes.
  }
}
