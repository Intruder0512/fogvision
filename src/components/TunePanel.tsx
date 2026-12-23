import { X } from 'lucide-react'
import { PARAM_SPECS, type Params } from '../engine/presets'
import type { ModelId } from '../engine/detector'
import type { CameraFeatures } from '../engine/engine'

export function TunePanel({ params, onParams, model, onModel, camera, zoom, onZoom, farFocus, onFarFocus, onClose }: {
  params: Params
  onParams: (p: Params) => void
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
