import { Volume2, X } from 'lucide-react'
import { play, unlockSound, type SoundName } from '../browser'
import { PARAM_SPECS, type Params } from '../engine/presets'
import type { AssistOptions } from '../engine/assist'
import type { ModelId } from '../engine/detector'
import type { CameraFeatures } from '../engine/engine'

const ASSIST_CHECKS: ['gap' | 'drift' | 'moved', string, string][] = [
  ['gap', 'Too close', 'Beeps once under 2 seconds behind, and keeps beeping under 1. In slow traffic, when you roll up close.'],
  ['drift', 'Lane drift', 'Needs clear lane lines. Quiet below 30 km/h.'],
  ['moved', 'Vehicle ahead has moved', 'Three rising notes, when you are standing still.'],
]

const SOUND_TESTS: [SoundName, string][] = [
  ['gap', 'Too close'], ['near', 'Very close'], ['closing', 'Closing in'], ['moved', 'Vehicle moved'], ['drift', 'Lane drift'],
]

export function TunePanel({
  params, onParams, assist, leadMetres, onAssist, model, onModel, camera, zoom, onZoom, farFocus, onFarFocus, onClose,
}: {
  params: Params
  onParams: (p: Params) => void
  /** Null while driver assist is off. */
  assist: AssistOptions | null
  /** Metres to the vehicle in front, for setting the correction. */
  leadMetres: number | null
  onAssist: (o: AssistOptions) => void
  model: ModelId
  onModel: (m: ModelId) => void
  camera: CameraFeatures | null
  zoom: number
  onZoom: (z: number) => void
  farFocus: boolean
  onFarFocus: (on: boolean) => void
  onClose: () => void
}) {
  return (
    <aside className="tune" aria-label="Tune">
      <div className="tune-head">
        <h2>Tune</h2>
        <button className="tool plain" onClick={onClose} aria-label="Close"><X aria-hidden="true" /></button>
      </div>

      {(camera?.zoom || camera?.farFocus) && (
        <fieldset>
          <legend>Camera</legend>
          {camera.zoom && (
            <Slider
              name="Zoom" {...camera.zoom} value={zoom} onChange={onZoom} digits={1}
            />
          )}
          {camera.farFocus && (
            <label className="check">
              <input type="checkbox" checked={farFocus} onChange={(e) => onFarFocus(e.target.checked)} />
              Lock focus on the distance
            </label>
          )}
        </fieldset>
      )}

      {assist && (
        <fieldset>
          <legend>Driver assist</legend>
          {ASSIST_CHECKS.map(([key, name, note]) => (
            <label className="check" key={key}>
              <input type="checkbox" checked={assist[key]} onChange={(e) => onAssist({ ...assist, [key]: e.target.checked })} />
              <span>{name} <small>{note}</small></span>
            </label>
          ))}
          <p className="hint">Tap to hear each sound. Turn up the phone's media volume if it is too quiet.</p>
          <div className="sound-tests">
            {SOUND_TESTS.map(([sound, name]) => (
              <button
                key={sound}
                onClick={() => {
                  unlockSound()
                  play(sound)
                }}
              >
                <Volume2 aria-hidden="true" />{name}
              </button>
            ))}
          </div>
          <Slider
            name="Distance correction" min={0.5} max={2} step={0.05} digits={2} value={assist.distanceScale}
            onChange={(distanceScale) => onAssist({ ...assist, distanceScale })}
          />
          <p className="hint">
            To set it, park with the phone 10 metres behind a car. Move the slider until it reads 10.{' '}
            <strong>{leadMetres === null ? 'No vehicle ahead now.' : `Now ${leadMetres.toFixed(1)} m.`}</strong>
          </p>
        </fieldset>
      )}

      <fieldset>
        <legend>Object detection</legend>
        <label className="check">
          <input type="radio" name="model" checked={model === 'fast'} onChange={() => onModel('fast')} />
          Fast
        </label>
        <label className="check">
          <input type="radio" name="model" checked={model === 'accurate'} onChange={() => onModel('accurate')} />
          <span>More accurate <small>Slower. Downloads 20 MB once.</small></span>
        </label>
      </fieldset>

      <fieldset>
        <legend>Picture</legend>
        {PARAM_SPECS.map((s) =>
          s.key === 'toon' ? (
            <label className="check" key={s.key}>
              <input
                type="checkbox" checked={params.toon > 0.5}
                onChange={(e) => onParams({ ...params, toon: e.target.checked ? 1 : 0 })}
              />
              {s.name}
            </label>
          ) : (
            <Slider
              key={s.key} name={s.name} min={s.min} max={s.max} step={s.step} value={params[s.key]}
              digits={s.step >= 1 ? 0 : s.step >= 0.1 ? 1 : 2}
              onChange={(v) => onParams({ ...params, [s.key]: v })}
            />
          ))}
      </fieldset>
    </aside>
  )
}

function Slider({ name, min, max, step, value, digits, onChange }: {
  name: string
  min: number
  max: number
  step: number
  value: number
  digits: number
  onChange: (v: number) => void
}) {
  return (
    <label className="slider">
      <span>{name}</span>
      <output>{value.toFixed(digits)}</output>
      <input type="range" min={min} max={max} step={step} value={value} onChange={(e) => onChange(Number(e.target.value))} />
    </label>
  )
}
