import {
  ArrowLeft, CarFront, Camera, Circle, Columns2, FolderOpen, Maximize, RotateCwSquare, ScanSearch, SignpostBig, SlidersHorizontal, Square, Volume2, VolumeX,
  type LucideIcon,
} from 'lucide-react'
import { useCallback, useEffect, useRef, useState, type PointerEvent, type ReactNode } from 'react'
import type { Opening } from '../App'
import { download, keepAwake, play, timestamp, toggleFullscreen, unlockSound } from '../browser'
import { roundDistance, type Lead } from '../engine/assist'
import { FogEngine, type CameraFeatures, type EngineStatus } from '../engine/engine'
import { fogLabel } from '../engine/fog'
import { PRESETS, type ModeId } from '../engine/presets'
import { allowOrientation, watchOrientation, type Turn } from '../orientation'
import { loadSettings, saveSettings, type Settings } from '../settings'
import { SIGN_KINDS, type ShownSign } from '../engine/signs'
import { FilePicker } from './FilePicker'
import { SignIcon } from './SignIcon'
import { TunePanel } from './TunePanel'

const MODES: [ModeId, string][] = [
  ['auto', 'Auto'], ['light', 'Light fog'], ['dense', 'Dense fog'], ['lane', 'Lane assist'],
  ['night', 'Night boost'], ['toon', 'Cartoon'], ['off', 'Off'],
]
const MODE_NAMES = Object.fromEntries(MODES) as Record<ModeId, string>

function cameraError(e: unknown): string {
  switch (e instanceof DOMException ? e.name : '') {
    case 'NotAllowedError':
      return 'Camera access is blocked. Allow the camera for this site in your browser settings, then start it again.'
    case 'NotFoundError':
    case 'OverconstrainedError':
      return 'No camera was found on this device. You can still open a photo or a video.'
    case 'NotReadableError':
      return 'Another app is using the camera. Close it, then start the camera again.'
    case 'NotSupportedError':
      return 'This page cannot use the camera. Open it over https in Chrome or Safari.'
    default:
      return 'The camera could not start. Try again, or open a photo or a video.'
  }
}

export function Live({ opening, onLeave }: { opening: Opening | null; onLeave: () => void }) {
  const host = useRef<HTMLDivElement>(null)
  const [engine, setEngine] = useState<FogEngine | null>(null)
  const [status, setStatus] = useState<EngineStatus | null>(null)
  const [settings, setSettings] = useState<Settings>(loadSettings)
  const [message, setMessage] = useState<string | null>(null)
  const [starting, setStarting] = useState(opening !== null)
  const [noWebgl, setNoWebgl] = useState(false)
  const [compare, setCompare] = useState(false)
  const [tuning, setTuning] = useState(false)
  const [controls, setControls] = useState(true)
  const [camera, setCamera] = useState<CameraFeatures | null>(null)
  const [zoom, setZoom] = useState(1)
  const [farFocus, setFarFocus] = useState(false)
  const [notice, setNotice] = useState<string | null>(null)
  /** How the phone lies compared with the page. */
  const [held, setHeld] = useState<Turn>(0)
  /** Added with the Rotate button: for phones without a motion sensor, and for files. */
  const [extra, setExtra] = useState<Turn>(0)

  const change = useCallback((part: Partial<Settings>) => setSettings((s) => ({ ...s, ...part })), [])
  useEffect(() => saveSettings(settings), [settings])

  // ---- Opening something ----

  const startCamera = useCallback(async (e: FogEngine) => {
    setMessage(null)
    setStarting(true)
    try {
      const features = await e.startCamera()
      setCamera(features)
      setZoom(features.zoom ? Math.max(1, features.zoom.min) : 1)
      setFarFocus(false)
      setExtra(0)
    } catch (error) {
      if (error instanceof DOMException && error.name === 'AbortError') return
      setMessage(cameraError(error))
    }
    setStarting(false)
  }, [])

  const openFile = useCallback(async (e: FogEngine, file: File) => {
    setMessage(null)
    setStarting(true)
    try {
      await e.openFile(file)
      setCamera(null)
      setExtra(0)
    } catch {
      setMessage('That file could not be opened. Try a JPEG or PNG photo, or an MP4 video.')
    }
    setStarting(false)
  }, [])

  useEffect(() => {
    const canvas = document.createElement('canvas')
    const overlay = document.createElement('canvas')
    let e: FogEngine
    try {
      e = new FogEngine(canvas, overlay, 'contain', setStatus)
    } catch {
      setNoWebgl(true)
      setStarting(false)
      return
    }
    host.current!.append(canvas, overlay)
    setStatus(e.status)
    setEngine(e)
    if (opening?.kind === 'camera') void startCamera(e)
    else if (opening) void openFile(e, opening.file)
    return () => {
      e.dispose()
      canvas.remove()
      overlay.remove()
      setEngine(null)
    }
  }, [opening, startCamera, openFile])

  // ---- Settings to engine ----

  useEffect(() => engine?.setMode(settings.mode, settings.custom), [engine, settings.mode, settings.custom])
  useEffect(() => engine?.setCompare(compare), [engine, compare])
  useEffect(() => engine?.setSplit(settings.split), [engine, settings.split])
  useEffect(() => {
    engine?.setDetection(settings.detect ? settings.model : null)
  }, [engine, settings.detect, settings.model])

  useEffect(() => engine?.setSigns(settings.signs), [engine, settings.signs])

  useEffect(() => {
    engine?.setAssist(settings.assist ? settings.assistOptions : null)
  }, [engine, settings.assist, settings.assistOptions])

  const showing = status !== null && status.source !== 'none'
  const live = status?.source === 'camera'

  // ---- Which way up ----

  useEffect(() => {
    if (!engine || !live) return
    const stop = watchOrientation((turn) => {
      setHeld(turn)
      setExtra(0)
    }, (degrees) => engine.setTilt(degrees))
    return () => {
      stop()
      setHeld(0)
      engine.setTilt(null)
    }
  }, [engine, live])

  const pictureTurn = (((live ? held : 0) + extra) % 360) as Turn
  // The buttons turn with the camera. A file is only turned itself, as the phone is held normally then.
  const pageTurn = live ? pictureTurn : 0
  useEffect(() => engine?.setTurn(pictureTurn), [engine, pictureTurn])
  // The stage has a new shape, so the boxes on it must be drawn again.
  useEffect(() => engine?.redraw(), [engine, pageTurn])

  useEffect(() => (showing ? keepAwake() : undefined), [showing])

  const danger = status?.danger ?? null
  useEffect(() => {
    if (!danger || !settings.sound) return
    play('closing')
    const timer = setInterval(() => play('closing'), 900)
    return () => clearInterval(timer)
  }, [danger, settings.sound])

  const assist = status?.assist ?? null
  const drift = assist?.drift ?? null
  const moved = assist?.moved ?? false
  const close = assist?.lead?.close ?? 0
  useEffect(() => {
    if (drift && settings.sound) play('drift')
  }, [drift, settings.sound])
  useEffect(() => {
    if (moved && settings.sound) play('moved')
  }, [moved, settings.sound])
  const lastGapSound = useRef(-Infinity)
  useEffect(() => {
    // "Closing in" has its own sound.
    if (!close || danger || !settings.sound) return
    if (close === 2) {
      play('near')
      const timer = setInterval(() => play('near'), 1200)
      return () => clearInterval(timer)
    }
    // In heavy traffic the gap is short most of the time, so this one is not repeated.
    if (performance.now() - lastGapSound.current < 8000) return
    lastGapSound.current = performance.now()
    play('gap')
  }, [close, danger, settings.sound])

  useEffect(() => {
    if (!notice) return
    const timer = setTimeout(() => setNotice(null), 3000)
    return () => clearTimeout(timer)
  }, [notice])

  // ---- Touching the picture: drag the compare line, or tap to hide the controls ----

  const press = useRef<{ x: number; y: number; dragging: boolean } | null>(null)
  const pointer = (ev: PointerEvent<HTMLDivElement>) => {
    if (!engine || !showing) return
    const x = across(ev, pageTurn)
    const picture = engine.picture()
    if (ev.type === 'pointerdown') {
      const dragging = compare && Math.abs(x - (picture.x + settings.split * picture.w)) < 44
      press.current = { x: ev.clientX, y: ev.clientY, dragging }
      ev.currentTarget.setPointerCapture(ev.pointerId)
    } else if (ev.type === 'pointermove') {
      if (press.current?.dragging) change({ split: picture.fraction(x) })
    } else {
      const p = press.current
      press.current = null
      if (ev.type === 'pointerup' && p && !p.dragging && Math.hypot(ev.clientX - p.x, ev.clientY - p.y) < 10) {
        setControls((c) => !c)
      }
    }
  }

  // ---- Saving ----

  const savePicture = async () => {
    try {
      download(await engine!.snapshot(), `rastadrishti_${timestamp()}.jpg`)
      setNotice('Picture saved')
    } catch {
      setNotice('The picture could not be saved')
    }
  }

  const toggleRecording = () => {
    if (status?.recordingSince) return engine!.stopRecording()
    try {
      engine!.startRecording((video) => {
        download(video, `rastadrishti_${timestamp()}.${video.type === 'video/mp4' ? 'mp4' : 'webm'}`)
        setNotice('Video saved')
      })
    } catch {
      setNotice('This browser cannot record video')
    }
  }

  if (noWebgl) {
    return (
      <div className="live">
        <div className="live-empty">
          <h1>This browser cannot run the filter</h1>
          <p>RastaDrishti needs WebGL. Update your browser, or turn on hardware acceleration in its settings.</p>
          <button className="button primary" onClick={onLeave}>Go back</button>
        </div>
      </div>
    )
  }

  const params = settings.mode === 'custom' ? settings.custom
    : PRESETS[settings.mode === 'auto' ? status?.autoMode ?? 'dense' : settings.mode]
  const visible = controls || tuning

  return (
    <div className={`live turn-${pageTurn}${danger ? ' is-danger' : ''}`}>
      <div
        className="stage" ref={host}
        onPointerDown={pointer} onPointerMove={pointer} onPointerUp={pointer} onPointerCancel={pointer}
      />

      {!showing && (
        <div className="live-empty">
          {starting ? <p role="status">Opening…</p> : (
            <>
              <h1>{message ? 'Nothing to show yet' : 'Choose what to look at'}</h1>
              {message && <p role="alert">{message}</p>}
              <div className="actions">
                <button
                  className="button primary"
                  onClick={() => {
                    unlockSound()
                    allowOrientation()
                    if (engine) void startCamera(engine)
                  }}
                >
                  Start camera
                </button>
                <FilePicker className="button" onPick={(f) => engine && void openFile(engine, f)}>
                  Open a photo or video
                </FilePicker>
              </div>
            </>
          )}
        </div>
      )}

      {danger ? <div className="alert" role="alert">{danger} closing in</div>
        : drift ? <div className="alert" role="alert">Drifting {drift}</div>
          : moved && <div className="alert is-calm" role="alert">Vehicle ahead has moved</div>}

      <div className={`bar top${visible ? '' : ' is-hidden'}`}>
        <button className="tool plain" onClick={onLeave} aria-label="Back to the home page">
          <ArrowLeft aria-hidden="true" />
        </button>
        {showing && status && <Readings status={status} settings={settings} />}
      </div>

      {showing && assist?.lead && <LeadCard lead={assist.lead} />}
      {showing && status && status.signs.length > 0 && <SignPanel signs={status.signs} moved={tuning} />}

      {message && showing && <div className="notice" role="alert">{message}</div>}
      {notice && <div className="notice" role="status">{notice}</div>}

      {showing && status && (
        <div className={`bar bottom${visible ? '' : ' is-hidden'}`}>
          <div className="tools">
            <Tool icon={ScanSearch} on={settings.detect} onClick={() => change({ detect: !settings.detect })}>
              Detect
            </Tool>
            <Tool
              icon={CarFront} on={settings.assist}
              // The vehicle in front comes from the object detector, so that is switched on too.
              onClick={() => change(settings.assist ? { assist: false } : { assist: true, detect: true })}
            >
              Assist
            </Tool>
            <Tool icon={SignpostBig} on={settings.signs} onClick={() => change({ signs: !settings.signs })}>
              Signs
            </Tool>
            <Tool
              icon={settings.sound ? Volume2 : VolumeX} on={settings.sound}
              onClick={() => {
                unlockSound()
                if (!settings.sound) play('moved')
                change({ sound: !settings.sound })
              }}
            >
              Sound
            </Tool>
            <Tool icon={Columns2} on={compare} onClick={() => setCompare(!compare)}>Compare</Tool>
            <Tool icon={SlidersHorizontal} on={tuning} onClick={() => setTuning(!tuning)}>Tune</Tool>
            <Tool icon={Camera} onClick={() => void savePicture()}>Picture</Tool>
            {FogEngine.canRecord() && (
              <Tool
                icon={status.recordingSince ? Square : Circle} on={status.recordingSince !== null}
                onClick={toggleRecording}
              >
                {status.recordingSince ? <Elapsed since={status.recordingSince} /> : 'Record'}
              </Tool>
            )}
            <FilePicker className="tool" onPick={(f) => engine && void openFile(engine, f)}>
              <FolderOpen aria-hidden="true" />Open
            </FilePicker>
            {status.source !== 'camera' && (
              <Tool
                icon={Camera}
                onClick={() => {
                  allowOrientation()
                  if (engine) void startCamera(engine)
                }}
              >
                Camera
              </Tool>
            )}
            <Tool
              icon={RotateCwSquare}
              onClick={() => {
                allowOrientation()
                setExtra((t) => ((t + 90) % 360) as Turn)
              }}
            >
              Rotate
            </Tool>
            {document.fullscreenEnabled && (
              <Tool icon={Maximize} onClick={() => void toggleFullscreen()}>Full screen</Tool>
            )}
          </div>
          <div className="modes" role="group" aria-label="Mode">
            {MODES.map(([id, name]) => (
              <button key={id} className="mode" aria-pressed={settings.mode === id} onClick={() => change({ mode: id })}>
                {name}
              </button>
            ))}
          </div>
        </div>
      )}

      {tuning && showing && (
        <TunePanel
          params={params} onParams={(custom) => change({ mode: 'custom', custom })}
          assist={settings.assist ? settings.assistOptions : null}
          leadMetres={assist?.lead?.metres ?? null}
          onAssist={(assistOptions) => change({ assistOptions })}
          model={settings.model} onModel={(model) => change({ model, detect: true })}
          camera={camera} zoom={zoom} farFocus={farFocus} onClose={() => setTuning(false)}
          onZoom={(z) => {
            setZoom(z)
            engine?.setZoom(z).catch(() => {})
          }}
          onFarFocus={(on) => {
            setFarFocus(on)
            engine?.setFarFocus(on).catch(() => setFarFocus(!on))
          }}
        />
      )}
    </div>
  )
}

/** Pixels from the left side of the picture area, as the person sees it. */
function across(ev: PointerEvent<HTMLDivElement>, turn: Turn): number {
  const r = ev.currentTarget.getBoundingClientRect()
  switch (turn) {
    case 90: return ev.clientY - r.top
    case 180: return r.right - ev.clientX
    case 270: return r.bottom - ev.clientY
    default: return ev.clientX - r.left
  }
}

function Tool({ icon: Icon, on, onClick, children }: {
  icon: LucideIcon
  on?: boolean
  onClick: () => void
  children: ReactNode
}) {
  return (
    <button className="tool" aria-pressed={on} onClick={onClick}>
      <Icon aria-hidden="true" />{children}
    </button>
  )
}

function Readings({ status, settings }: { status: EngineStatus; settings: Settings }) {
  const { fog, detector } = status
  const objects = detector === 'loading' ? 'Loading detector…'
    : detector === 'failed' ? 'Detector could not load. Turn Detect off and on to retry.'
      : detector === 'on' ? (status.objects === 1 ? '1 object' : `${status.objects} objects`) : null
  const signs = status.signReader === 'loading' ? 'Loading sign reader…'
    : status.signReader === 'failed' ? 'Sign reader could not load. Turn Signs off and on to retry.' : null
  return (
    <div className="readings">
      {fog && (
        <span className="fog">
          <span className="fog-meter" aria-hidden="true"><span style={{ width: `${fog.density * 100}%` }} /></span>
          {fogLabel(fog.density)}
        </span>
      )}
      {settings.mode === 'auto' && <span>Auto: {MODE_NAMES[status.autoMode]}</span>}
      {objects && <span>{objects}</span>}
      {signs && <span>{signs}</span>}
      {status.speed !== null && <span className="fps">{status.speed} km/h</span>}
      {status.speedState === 'waiting' && <span>Finding speed…</span>}
      {status.speedState === 'blocked' && <span>Allow location to see speed</span>}
      {status.fps !== null && <span className="fps">{status.fps} fps</span>}
      {status.detections !== null && <span className="fps">Detection {status.detections}/s</span>}
    </div>
  )
}

/** The vehicle in front. Stays on screen when the controls are hidden. */
function LeadCard({ lead }: { lead: Lead }) {
  return (
    <div className={`lead${lead.close ? ' is-close' : ''}`}>
      <span>{lead.label} ahead</span>
      <strong><small>about</small> {roundDistance(lead.metres)}</strong>
      {lead.gap !== null && <span>{lead.gap.toFixed(1)} s gap</span>}
      {lead.close > 0 && <span className="lead-warning">{lead.close === 2 ? 'Very close' : 'Too close'}</span>}
    </div>
  )
}

/** The road signs seen lately, newest at the top. Stays on screen when the controls are hidden. */
function SignPanel({ signs, moved }: { signs: ShownSign[]; moved: boolean }) {
  return (
    <ul className={`signs${moved ? ' is-left' : ''}`} aria-label="Road signs" aria-live="polite">
      {signs.map(({ kind }) => (
        <li key={kind}>
          <SignIcon kind={kind} />
          {SIGN_KINDS[kind].name}
        </li>
      ))}
    </ul>
  )
}

function Elapsed({ since }: { since: number }) {
  const [now, setNow] = useState(Date.now)
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 500)
    return () => clearInterval(timer)
  }, [])
  const s = Math.max(0, Math.floor((now - since) / 1000))
  return <>{Math.floor(s / 60)}:{String(s % 60).padStart(2, '0')}</>
}
