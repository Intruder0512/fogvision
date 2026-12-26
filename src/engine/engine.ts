import { SpeedMeter, type SpeedState } from '../speed'
import type { Turn } from '../orientation'
import { DriveAssist, horizonAt, isOwnCar, type AssistOptions, type AssistReading } from './assist'
import { Detector, type ModelId } from './detector'
import { chooseMode, type FogReading } from './fog'
import { LaneFinder } from './lanes'
import { StillMeter } from './still'
import { FogPipeline, type FrameSource } from './pipeline'
import { INPUT_SIZE, INPUT_STEP } from './yolox'
import { mixParams, PRESETS, type ModeId, type Params, type PresetId } from './presets'
import { Tracker, type Track } from './tracker'
import { drawLanes, drawSignBoxes, drawSignPanel, drawTracks, FittedPicture } from './overlay'
import { SignReader } from './signreader'
import { SignMemory, type ShownSign } from './signs'
import spriteUrl from '../assets/signs.webp'

export type SourceKind = 'none' | 'camera' | 'photo' | 'video'
export type DetectorState = 'off' | 'loading' | 'on' | 'failed'

/** What the interface shows. A new object is made for every change. */
export interface EngineStatus {
  source: SourceKind
  fps: number | null
  fog: FogReading | null
  /** The mode that auto has picked. */
  autoMode: PresetId
  detector: DetectorState
  /** Finished detections in the last second. */
  detections: number | null
  objects: number
  signReader: DetectorState
  /** Newest first. */
  signs: ShownSign[]
  danger: string | null
  /** Null while driver assist is off. */
  assist: AssistReading | null
  /** Whole km/h, or null when not known. */
  speed: number | null
  speedState: SpeedState
  recordingSince: number | null
}

export interface CameraFeatures {
  zoom: { min: number; max: number; step: number } | null
  farFocus: boolean
}

const MAX_SIDE = 1280
const AUTO_DELAY_MS = 1500
const DETECT_EVERY_MS = 100
const READ_SIGNS_EVERY_MS = 200
const FIND_LANES_EVERY_MS = 90
/** How long the dashboard is remembered after it was last seen. */
const DASHBOARD_MS = 20_000
const MAX_RECORDING_MS = 10 * 60_000

// Camera controls that TypeScript's own types do not list yet.
type Extra = { zoom?: { min: number; max: number; step: number }; focusMode?: string[]; focusDistance?: { min: number; max: number } }

/**
 * Runs the live view: takes frames from the camera, a photo or a video, filters them, finds
 * objects, and draws the result. React only sends it settings and shows its status.
 */
export class FogEngine {
  status: EngineStatus = {
    source: 'none', fps: null, fog: null, autoMode: 'dense', detector: 'off', detections: null, objects: 0, danger: null,
    signReader: 'off', signs: [], assist: null, speed: null, speedState: 'off', recordingSince: null,
  }

  private pipeline: FogPipeline | null
  private source: FrameSource | null = null
  private stream: MediaStream | null = null
  private objectUrl: string | null = null
  private raf = 0
  private sourceVersion = 0
  private turn: Turn = 0
  /** Degrees that the camera looks above the horizon. Null without a motion sensor. */
  private tilt: number | null = null
  private stillMeter = new StillMeter()

  private mode: ModeId = 'dense'
  private target: Params = PRESETS.dense
  private shown: Params = PRESETS.dense
  private compare = false
  private split = 0.5

  private lastFrameTime = -1
  private redraws = 0
  private frames = 0
  private framesSince = 0
  private lastTick = 0
  private autoCandidate: PresetId | null = null
  private autoSince = 0

  private detector: Detector | null = null
  private readonly tracker = new Tracker()
  private tracks: Track[] = []
  private lastDetection = 0
  private detectionVersion = 0
  private detections = 0

  private signReader: SignReader | null = null
  private readonly signMemory = new SignMemory()
  private lastSignRead = 0
  private signVersion = 0
  private signReadMs = 0
  private readonly sprite = new Image()

  private assistOptions: AssistOptions | null = null
  private readonly driveAssist = new DriveAssist()
  private readonly laneFinder = new LaneFinder()
  private readonly speedMeter = new SpeedMeter(() => this.update({ speedState: this.speedMeter.state }))
  private lastLanes = 0
  /** The top of the car's own dashboard or bonnet, when it is in the picture. */
  private dashboard: { top: number; t: number } | null = null
  private zoom = 1

  private recorder: MediaRecorder | null = null
  private composite: HTMLCanvasElement | null = null
  private recordingTimer = 0

  constructor(
    private readonly canvas: HTMLCanvasElement,
    private readonly overlay: HTMLCanvasElement | null,
    private readonly fit: 'contain' | 'cover',
    private readonly onStatus: (status: EngineStatus) => void = () => {},
  ) {
    this.pipeline = new FogPipeline(canvas)
    canvas.addEventListener('webglcontextlost', this.onContextLost)
    canvas.addEventListener('webglcontextrestored', this.onContextRestored)
    window.addEventListener('resize', this.redraw)
    this.raf = requestAnimationFrame(this.loop)
  }

  dispose() {
    cancelAnimationFrame(this.raf)
    this.stopRecording()
    this.clearSource()
    this.detector?.dispose()
    this.signReader?.dispose()
    this.speedMeter.stop()
    this.canvas.removeEventListener('webglcontextlost', this.onContextLost)
    this.canvas.removeEventListener('webglcontextrestored', this.onContextRestored)
    window.removeEventListener('resize', this.redraw)
    this.pipeline?.dispose()
    this.pipeline = null
  }

  private update(change: Partial<EngineStatus>) {
    this.status = { ...this.status, ...change }
    this.onStatus(this.status)
  }

  // ---- Settings ----

  setMode(mode: ModeId, custom: Params) {
    this.mode = mode
    this.autoCandidate = null
    this.target = mode === 'custom' ? custom : PRESETS[mode === 'auto' ? this.status.autoMode : mode]
    if (mode === 'custom') this.shown = custom
    this.redraw()
  }

  setCompare(on: boolean) {
    this.compare = on
    this.redraw()
  }

  setSplit(split: number) {
    this.split = Math.min(1, Math.max(0, split))
    this.redraw()
  }

  /** Says how far the source's picture lies on its side. Everything after this sees it upright. */
  setTurn(turn: Turn) {
    if (turn === this.turn) return
    this.turn = turn
    this.pipeline?.reset()
    // Answers still on their way belong to the picture as it lay before.
    this.detectionVersion = this.signVersion = -1
    this.clearTracks()
    this.clearSigns()
    this.clearAssist()
    this.redraw()
  }

  /** Not a reason to draw again: it changes all the time. */
  setTilt(degrees: number | null) {
    // Smoothed, because bumps and braking disturb the sensor.
    this.tilt = degrees === null || this.tilt === null ? degrees : this.tilt + (degrees - this.tilt) * 0.05
  }

  /** The part of the element that the picture covers. */
  picture(): FittedPicture {
    // Not getBoundingClientRect(), which swaps the sides when the page is turned.
    return new FittedPicture(this.canvas.clientWidth, this.canvas.clientHeight, this.pipeline?.width || 16, this.pipeline?.height || 9, this.fit)
  }

  /** Asks for a few more frames, so a still photo settles after a change. */
  readonly redraw = () => {
    this.redraws = 12
  }

  // ---- Sources ----

  async startCamera(): Promise<CameraFeatures> {
    if (!navigator.mediaDevices?.getUserMedia) {
      throw new DOMException('No camera access here', 'NotSupportedError')
    }
    const version = ++this.sourceVersion
    const stream = await navigator.mediaDevices.getUserMedia({
      video: { facingMode: { ideal: 'environment' }, width: { ideal: 1280 }, height: { ideal: 720 }, frameRate: { ideal: 30 } },
      audio: false,
    })
    const stop = () => stream.getTracks().forEach((t) => t.stop())
    if (version !== this.sourceVersion || !this.pipeline) {
      stop()
      throw new DOMException('Replaced by another source', 'AbortError')
    }
    const video = this.makeVideo()
    video.srcObject = stream
    this.clearSource()
    this.stream = stream
    this.useSource(video, 'camera')
    await video.play().catch(() => {})
    const track = stream.getVideoTracks()[0]
    track.addEventListener('ended', () => {
      if (this.stream === stream) this.clearSource()
    })
    const caps = (track.getCapabilities?.() ?? {}) as Extra
    return {
      zoom: caps.zoom && caps.zoom.max > caps.zoom.min ? caps.zoom : null,
      farFocus: Boolean(caps.focusMode?.includes('manual') && caps.focusDistance),
    }
  }

  async openFile(file: File) {
    const version = ++this.sourceVersion
    if (file.type.startsWith('video/')) {
      const url = URL.createObjectURL(file)
      const video = this.makeVideo()
      video.loop = true
      video.src = url
      try {
        await new Promise((resolve, reject) => {
          video.onloadeddata = resolve
          video.onerror = reject
        })
      } catch {
        URL.revokeObjectURL(url)
        throw new Error('unreadable')
      }
      if (version !== this.sourceVersion || !this.pipeline) return URL.revokeObjectURL(url)
      this.clearSource()
      this.objectUrl = url
      this.useSource(video, 'video')
      await video.play().catch(() => {})
      return
    }
    const bitmap = await createImageBitmap(file, { imageOrientation: 'from-image' })
    if (version !== this.sourceVersion || !this.pipeline) return bitmap.close()
    // Drawn to a canvas first: WebGL ignores its flip setting for an ImageBitmap.
    const photo = toCanvas(bitmap)
    this.clearSource()
    this.useSource(photo, 'photo')
  }

  showImage(image: HTMLImageElement) {
    this.sourceVersion++
    this.clearSource()
    this.useSource(image, 'photo')
  }

  close() {
    this.sourceVersion++
    this.stopRecording()
    this.clearSource()
  }

  private makeVideo() {
    const video = document.createElement('video')
    video.muted = true
    video.playsInline = true
    return video
  }

  private useSource(source: FrameSource, kind: SourceKind) {
    this.source = source
    this.pipeline?.reset()
    this.zoom = 1
    this.redraw()
    this.update({ source: kind, fps: null, fog: null })
    this.watchSpeed()
  }

  private clearSource() {
    this.stream?.getTracks().forEach((t) => t.stop())
    this.stream = null
    if (this.source instanceof HTMLVideoElement) {
      this.source.pause()
      this.source.srcObject = null
      this.source.removeAttribute('src')
    }
    if (this.objectUrl) URL.revokeObjectURL(this.objectUrl)
    this.objectUrl = null
    this.source = null
    this.lastFrameTime = -1
    this.clearTracks()
    this.clearSigns()
    this.clearAssist()
    if (this.status.source !== 'none') this.update({ source: 'none', fps: null, fog: null })
    this.watchSpeed()
  }

  async setZoom(zoom: number) {
    this.tracker.reset()   // Zooming makes everything grow, which would look like closing in.
    this.clearAssist()
    this.zoom = zoom
    await this.constrain({ zoom })
  }

  /** Parks the lens at its farthest focus, because autofocus hunts in fog. */
  async setFarFocus(on: boolean) {
    const caps = this.stream?.getVideoTracks()[0]?.getCapabilities?.() as Extra | undefined
    await this.constrain(on && caps?.focusDistance
      ? { focusMode: 'manual', focusDistance: caps.focusDistance.max } : { focusMode: 'continuous' })
  }

  private async constrain(settings: Record<string, unknown>) {
    await this.stream?.getVideoTracks()[0]?.applyConstraints({ advanced: [settings as MediaTrackConstraintSet] })
  }

  // ---- Object detection ----

  setDetection(model: ModelId | null) {
    this.detector?.dispose()
    this.detector = null
    this.clearTracks()
    if (!model) return this.update({ detector: 'off' })
    this.update({ detector: 'loading' })
    const detector = new Detector(model, {
      ready: () => {
        this.update({ detector: 'on' })
        this.redraw()
      },
      result: (all) => {
        this.detections++
        if (this.detectionVersion !== this.sourceVersion || !this.source || !this.pipeline) return this.redraw()
        const aspect = this.pipeline.width / this.pipeline.height
        const horizon = horizonAt(this.tilt ?? 0, aspect, this.zoom)
        for (const d of all) {
          if (d.group !== 'vehicle' || d.w > 0.85 || !isOwnCar(d, horizon)) continue
          const top = this.dashboard ? Math.min(d.y, this.dashboard.top + 0.01) : d.y
          this.dashboard = { top, t: this.lastDetection }
        }
        const detections = all.filter((d) => !(d.group === 'vehicle' && isOwnCar(d, horizon)))
        // A photo has no next frame to confirm against, so it is counted twice.
        if (this.status.source === 'photo') {
          this.tracker.reset()
          this.tracker.update(detections, 0)
        }
        this.showTracks(this.tracker.update(detections, this.lastDetection))
        if (this.status.source === 'photo') this.assist(this.lastDetection)
      },
      error: (message) => {
        console.error('Detector:', message)
        detector.dispose()
        if (this.detector !== detector) return
        this.detector = null
        this.clearTracks()
        this.update({ detector: 'failed' })
      },
    })
    this.detector = detector
  }

  /** Returns whether a picture was sent, so that signs are read from a different frame. */
  private detect(now: number): boolean {
    if (!this.detector?.idle || !this.pipeline || now - this.lastDetection < DETECT_EVERY_MS) return false
    const frame = this.pipeline.detectorFrame(INPUT_SIZE, INPUT_STEP)
    if (!frame) return false
    this.lastDetection = now
    this.detectionVersion = this.sourceVersion
    this.detector.detect(frame, this.pipeline.width, this.pipeline.height)
    return true
  }

  // ---- Driver assist ----

  setAssist(options: AssistOptions | null) {
    const before = this.assistOptions
    this.assistOptions = options
    if (!options || !before) this.clearAssist()
    this.watchSpeed()
    this.redraw()
  }

  /** The phone's location is only used while the camera runs with driver assist on. */
  private watchSpeed() {
    if (this.assistOptions && this.status.source === 'camera') this.speedMeter.start()
    else this.speedMeter.stop()
  }

  private assist(now: number) {
    if (!this.assistOptions || !this.pipeline) return
    const photo = this.status.source === 'photo'
    if (!photo && now - this.lastLanes < FIND_LANES_EVERY_MS) return
    const picture = this.pipeline.laneFrame()
    if (!picture) return
    this.lastLanes = now
    if (this.dashboard && now - this.dashboard.t > DASHBOARD_MS) this.dashboard = null
    // Edges of the dashboard look like lines on the road.
    const floor = this.dashboard ? Math.min(0.95, this.dashboard.top - 0.01) : 0.95
    const aspect = picture.width / picture.height
    const level = this.tilt === null ? undefined : horizonAt(this.tilt, aspect, this.zoom)
    let lanes = null
    let still = null
    if (photo) {
      // The lane finder wants to see lines hold still for a while, which they do in a photo.
      this.laneFinder.reset()
      for (let t = 0; t <= 1500; t += 100) lanes = this.laneFinder.update(picture, t, floor, level)
      this.driveAssist.reset()
    } else {
      lanes = this.laneFinder.update(picture, now, floor, level)
      still = this.stillMeter.update(picture, now, this.tracks, lanes?.floor ?? Math.min(floor, 0.8))
    }
    this.showAssist(this.driveAssist.update({
      tracks: this.tracks, lanes, speed: this.speedMeter.speed, still, aspect,
      zoom: this.zoom, now,
    }, this.assistOptions))
  }

  private showAssist(assist: AssistReading) {
    const { speed } = this.speedMeter
    const kmh = speed === null ? null : Math.round(speed * 3.6)
    const before = this.status.assist
    // The interface only shows rounded values, so it is not told about every small change.
    if (before && assistKey(before) === assistKey(assist) && kmh === this.status.speed) this.status.assist = assist
    else this.update({ assist, speed: kmh })
    this.drawOverlay()
  }

  private clearAssist() {
    this.dashboard = null
    this.stillMeter.reset()
    this.driveAssist.reset()
    this.laneFinder.reset()
    if (this.status.assist) this.update({ assist: null, speed: null })
    this.drawOverlay()
  }

  // ---- Road signs ----

  setSigns(on: boolean) {
    this.signReader?.dispose()
    this.signReader = null
    this.clearSigns()
    if (!on) return this.update({ signReader: 'off' })
    if (!this.sprite.src) this.sprite.src = spriteUrl
    this.update({ signReader: 'loading' })
    const reader = new SignReader({
      ready: () => {
        this.update({ signReader: 'on' })
        this.redraw()
      },
      result: (signs) => {
        this.signReadMs = performance.now() - this.lastSignRead
        if (this.signVersion !== this.sourceVersion || !this.source) return this.redraw()
        const photo = this.status.source === 'photo'
        if (photo) this.signMemory.reset()
        this.showSigns(this.signMemory.update(signs, this.lastSignRead, photo))
      },
      error: (message) => {
        console.error('Sign reader:', message)
        reader.dispose()
        if (this.signReader !== reader) return
        this.signReader = null
        this.clearSigns()
        this.update({ signReader: 'failed' })
      },
    })
    this.signReader = reader
  }

  private readSigns(now: number) {
    // On a slow phone, signs wait longer, so that vehicles come first.
    const pause = Math.max(READ_SIGNS_EVERY_MS, this.detector ? 3 * this.signReadMs : 0)
    if (!this.signReader?.idle || !this.pipeline || now - this.lastSignRead < pause) return
    const frame = this.pipeline.signFrame()
    if (!frame) return
    this.lastSignRead = now
    this.signVersion = this.sourceVersion
    this.signReader.read(frame)
  }

  private showSigns(signs: ShownSign[]) {
    const before = this.status.signs
    if (!signs.length && !before.length) return
    const same = signs.length === before.length && signs.every((s, i) => s.kind === before[i].kind)
    if (same) this.status.signs = signs   // Only the boxes moved, which the interface does not show.
    else this.update({ signs })
    this.drawOverlay()
  }

  private clearSigns() {
    this.signMemory.reset()
    this.showSigns([])
  }

  private showTracks(tracks: Track[]) {
    this.tracks = tracks
    this.drawOverlay()
    const danger = tracks.find((t) => t.danger)?.label ?? null
    if (tracks.length !== this.status.objects || danger !== this.status.danger) {
      this.update({ objects: tracks.length, danger })
    }
  }

  private clearTracks() {
    this.tracker.reset()
    this.showTracks([])
  }

  private drawOverlay() {
    const { overlay } = this
    if (!overlay) return
    const dpr = Math.min(2, window.devicePixelRatio || 1)
    const w = Math.round(overlay.clientWidth * dpr)
    const h = Math.round(overlay.clientHeight * dpr)
    if (overlay.width !== w || overlay.height !== h) {
      overlay.width = w
      overlay.height = h
    }
    const ctx = overlay.getContext('2d')!
    ctx.setTransform(1, 0, 0, 1, 0, 0)
    ctx.clearRect(0, 0, w, h)
    if (!this.tracks.length && !this.status.signs.length && !this.status.assist?.lanes) return
    const p = this.picture()
    const tracks = this.tracker.at(this.lastTick)
    ctx.setTransform(dpr, 0, 0, dpr, p.x * dpr, p.y * dpr)
    drawLanes(ctx, this.status.assist, p.w, p.h, 1)
    drawTracks(ctx, tracks, this.status.assist, p.w, p.h, 1)
    drawSignBoxes(ctx, this.status.signs, p.w, p.h, 1)
  }

  // ---- Loop ----

  private readonly loop = (now: number) => {
    this.raf = requestAnimationFrame(this.loop)
    const { source, pipeline } = this
    if (!source || !pipeline) return
    const size = this.frameSize(source)
    if (!size) return

    const fresh = source instanceof HTMLVideoElement && source.currentTime !== this.lastFrameTime
    if (fresh) {
      this.lastFrameTime = source.currentTime
      this.frames++
    }
    const step = Math.min(100, now - this.lastTick)
    this.lastTick = now
    this.stepAuto(now)
    const moving = this.shown !== this.target
    if (moving) this.stepParams(step)
    if (!fresh && !moving && this.redraws <= 0) return
    if (this.redraws > 0) this.redraws--

    const picture = this.picture()
    try {
      pipeline.render(source, size[0], size[1], {
        params: this.shown, compare: this.compare, split: this.split,
        lineWidth: 1.5 / Math.max(1, picture.w), turn: this.turn,
      })
    } catch (e) {
      console.error(e)
      return
    }
    // A photo is only searched once it has settled, or when detection was just turned on.
    const photo = this.status.source === 'photo' && this.redraws === 0
    if (photo) {
      this.detect(now)
      this.readSigns(now)
      this.assist(now)
    } else if (fresh) {
      if (!this.detect(now)) this.readSigns(now)
      this.assist(now)
    }
    // The boxes move along with the vehicles between two detections.
    if (this.redraws > 0 || (fresh && this.tracks.length)) this.drawOverlay()
    if (this.recorder) this.drawComposite()

    if (now - this.framesSince >= 1000) {
      const gap = now - this.framesSince
      const fps = this.status.source === 'photo' || gap > 3000 ? null : Math.round((this.frames * 1000) / gap)
      const detections = fps === null || !this.detector?.ready ? null : Math.round((this.detections * 1000) / gap)
      this.frames = 0
      this.detections = 0
      this.framesSince = now
      this.update({ fps, detections, fog: pipeline.fog })
    } else if (!this.status.fog && pipeline.fog) {
      this.update({ fog: pipeline.fog })
    }
  }

  private frameSize(source: FrameSource): [number, number] | null {
    let w: number
    let h: number
    if (source instanceof HTMLVideoElement) {
      if (source.readyState < 2) return null
      w = source.videoWidth
      h = source.videoHeight
    } else if (source instanceof HTMLImageElement) {
      w = source.naturalWidth
      h = source.naturalHeight
    } else {
      w = source.width
      h = source.height
    }
    if (!w || !h) return null
    if (this.turn % 180) [w, h] = [h, w]
    const s = Math.min(1, MAX_SIDE / Math.max(w, h))
    return [Math.max(8, Math.round(w * s)), Math.max(8, Math.round(h * s))]
  }

  private stepParams(ms: number) {
    const next = mixParams(this.shown, this.target, 1 - Math.exp(-ms / 150))
    const done = Object.keys(next).every((k) => next[k as keyof Params] === this.target[k as keyof Params])
    this.shown = done ? this.target : next
  }

  /** In auto, a new mode must stay the best choice for a moment before it is used. */
  private stepAuto(now: number) {
    const fog = this.pipeline?.fog
    if (this.mode !== 'auto' || !fog) return
    const best = chooseMode(fog, this.status.autoMode)
    if (best === this.status.autoMode) {
      this.autoCandidate = null
      return
    }
    if (best !== this.autoCandidate) {
      this.autoCandidate = best
      this.autoSince = now
    }
    if (this.status.source !== 'photo' && now - this.autoSince < AUTO_DELAY_MS) return
    this.autoCandidate = null
    this.target = PRESETS[best]
    this.redraw()
    this.update({ autoMode: best })
  }

  private readonly onContextLost = (e: Event) => {
    e.preventDefault()
    this.pipeline = null
  }

  private readonly onContextRestored = () => {
    this.pipeline = new FogPipeline(this.canvas)
    this.redraw()
  }

  // ---- Saving ----

  private drawComposite(): HTMLCanvasElement {
    const c = (this.composite ??= document.createElement('canvas'))
    const { canvas } = this
    // Video encoders want even sizes. A size change would end a recording, so it is kept then.
    if (!this.recorder) {
      c.width = canvas.width & ~1
      c.height = canvas.height & ~1
    }
    const ctx = c.getContext('2d')!
    const s = Math.min(c.width / canvas.width, c.height / canvas.height)
    const w = canvas.width * s
    const h = canvas.height * s
    ctx.setTransform(1, 0, 0, 1, 0, 0)
    ctx.fillStyle = '#000'
    ctx.fillRect(0, 0, c.width, c.height)
    ctx.translate((c.width - w) / 2, (c.height - h) / 2)
    ctx.drawImage(canvas, 0, 0, w, h)
    const scale = Math.max(1, Math.max(w, h) / 900)
    drawLanes(ctx, this.status.assist, w, h, scale)
    drawTracks(ctx, this.tracker.at(this.lastTick), this.status.assist, w, h, scale)
    drawSignBoxes(ctx, this.status.signs, w, h, scale)
    if (this.sprite.complete && this.sprite.naturalWidth) drawSignPanel(ctx, this.sprite, this.status.signs, w, scale)
    return c
  }

  /** The picture as shown, with any object boxes, as a JPEG. */
  async snapshot(): Promise<Blob> {
    const { source, pipeline } = this
    const size = source && this.frameSize(source)
    if (!pipeline || !source || !size) throw new Error('Nothing to save')
    // The canvas can be read only right after drawing.
    pipeline.render(source, size[0], size[1], {
      params: this.shown, compare: this.compare, split: this.split, lineWidth: 1 / size[0], turn: this.turn,
    })
    const c = this.recorder ? this.composite! : this.drawComposite()
    return new Promise((resolve, reject) =>
      c.toBlob((b) => (b ? resolve(b) : reject(new Error('Could not save'))), 'image/jpeg', 0.92))
  }

  static canRecord(): boolean {
    return typeof MediaRecorder !== 'undefined' && 'captureStream' in HTMLCanvasElement.prototype
  }

  /** Records the picture as shown, without sound. `done` receives the finished video. */
  startRecording(done: (video: Blob) => void) {
    if (this.recorder || !this.source) return
    const stream = this.drawComposite().captureStream(30)
    const mimeType = ['video/mp4;codecs=avc1.42E01F', 'video/mp4', 'video/webm;codecs=vp9', 'video/webm']
      .find((t) => MediaRecorder.isTypeSupported(t))
    const recorder = new MediaRecorder(stream, { mimeType, videoBitsPerSecond: 6_000_000 })
    const parts: Blob[] = []
    recorder.ondataavailable = (e) => e.data.size && parts.push(e.data)
    recorder.onstop = () => {
      stream.getTracks().forEach((t) => t.stop())
      if (parts.length) done(new Blob(parts, { type: recorder.mimeType.split(';')[0] }))
    }
    recorder.start(1000)
    this.recorder = recorder
    this.recordingTimer = window.setTimeout(() => this.stopRecording(), MAX_RECORDING_MS)
    this.redraw()
    this.update({ recordingSince: Date.now() })
  }

  stopRecording() {
    if (!this.recorder) return
    clearTimeout(this.recordingTimer)
    this.recorder.stop()
    this.recorder = null
    this.update({ recordingSince: null })
  }
}

/** What the interface shows of a reading, for telling whether it changed. */
function assistKey({ lead, lanes, drift, moved }: AssistReading): string {
  return [
    lead?.label, lead && Math.round(lead.metres * 2), lead?.gap?.toFixed(1), lead?.close, lanes !== null, drift, moved,
  ].join()
}

function toCanvas(bitmap: ImageBitmap): HTMLCanvasElement {
  const s = Math.min(1, MAX_SIDE / Math.max(bitmap.width, bitmap.height))
  const c = document.createElement('canvas')
  c.width = Math.max(8, Math.round(bitmap.width * s))
  c.height = Math.max(8, Math.round(bitmap.height * s))
  const ctx = c.getContext('2d')!
  ctx.imageSmoothingQuality = 'high'
  ctx.drawImage(bitmap, 0, 0, c.width, c.height)
  bitmap.close()
  return c
}
