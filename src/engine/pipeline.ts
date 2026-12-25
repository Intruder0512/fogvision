/*
 * The Fog Vision image pipeline. Ported from the original web app by Narendra Sisodiya
 * (https://github.com/nsisodiya/fog-vision, MIT License). Added here: colour control, a true
 * "off", fog statistics, a separate picture for the object detector, and context recovery.
 */
import quadVert from './shaders/quad.vert?raw'
import head from './shaders/head.glsl?raw'
import toonHead from './shaders/toonhead.glsl?raw'
import accumulateFrag from './shaders/accumulate.frag?raw'
import meanFrag from './shaders/stats_mean.frag?raw'
import devFrag from './shaders/stats_dev.frag?raw'
import blurFrag from './shaders/blur.frag?raw'
import dehazeFrag from './shaders/dehaze.frag?raw'
import turnFrag from './shaders/turn.frag?raw'
import copyFrag from './shaders/copy.frag?raw'
import tensorFrag from './shaders/structure_tensor.frag?raw'
import bilateralFrag from './shaders/bilateral.frag?raw'
import dogFrag from './shaders/dog.frag?raw'
import flowFrag from './shaders/flow.frag?raw'
import toonFrag from './shaders/toon.frag?raw'
import { isNeutral, PRESETS, type Params } from './presets'
import { measureFog, type FogReading } from './fog'
import type { GreyPicture } from './lanes'
import type { Turn } from '../orientation'

export type FrameSource = HTMLVideoElement | HTMLImageElement | HTMLCanvasElement

export interface FrameOptions {
  /** How far the picture lies on its side: its true "up" points this many degrees clockwise of its top. */
  turn: Turn
  params: Params
  compare: boolean
  split: number
  /** Half width of the compare line as a fraction of the picture width. */
  lineWidth: number
}

/** The whole picture for the sign reader: RGBA, bottom row first. */
export interface SignFrame {
  pixels: Uint8Array<ArrayBuffer>
  width: number
  height: number
  /** True when the fog filter was applied. */
  cleared: boolean
}

/** The detector's input: the picture at the top left, padded to sizes that the network accepts. */
export interface DetectorFrame {
  pixels: Uint8Array<ArrayBuffer>
  width: number
  height: number
  /** Detector pixels per picture pixel. */
  scale: number
}

const DEHAZE_KEYS = ['omega', 'cgain', 'flat', 'expo', 'gam', 'dn', 'edge', 'mono', 'sat'] as const
const STATS_EVERY = 6
const LANE_SIDE = 480

/** Where the upright picture's right and up lie in a picture turned this far. */
const AXES: Record<Exclude<Turn, 0>, [[number, number], [number, number]]> = {
  90: [[0, -1], [1, 0]], 180: [[-1, 0], [0, -1]], 270: [[0, 1], [-1, 0]],
}

interface Target {
  tex: WebGLTexture
  fbo: WebGLFramebuffer
  w: number
  h: number
}

class Program {
  private readonly program: WebGLProgram
  private readonly locations = new Map<string, WebGLUniformLocation | null>()

  constructor(private readonly gl: WebGLRenderingContext, frag: string) {
    const program = gl.createProgram()!
    for (const [type, source] of [[gl.VERTEX_SHADER, quadVert], [gl.FRAGMENT_SHADER, frag]] as const) {
      const shader = gl.createShader(type)!
      gl.shaderSource(shader, source)
      gl.compileShader(shader)
      if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS) && !gl.isContextLost()) {
        throw new Error(`Shader: ${gl.getShaderInfoLog(shader)}`)
      }
      gl.attachShader(program, shader)
      gl.deleteShader(shader)
    }
    gl.bindAttribLocation(program, 0, 'p')
    gl.linkProgram(program)
    if (!gl.getProgramParameter(program, gl.LINK_STATUS) && !gl.isContextLost()) {
      throw new Error(`Link: ${gl.getProgramInfoLog(program)}`)
    }
    this.program = program
  }

  use() {
    this.gl.useProgram(this.program)
    return this
  }

  private at(name: string) {
    if (!this.locations.has(name)) {
      this.locations.set(name, this.gl.getUniformLocation(this.program, name))
    }
    return this.locations.get(name)!
  }

  set(name: string, x: number, y?: number) {
    if (y === undefined) this.gl.uniform1f(this.at(name), x)
    else this.gl.uniform2f(this.at(name), x, y)
    return this
  }

  texture(name: string, unit: number, tex: WebGLTexture) {
    const { gl } = this
    gl.activeTexture(gl.TEXTURE0 + unit)
    gl.bindTexture(gl.TEXTURE_2D, tex)
    gl.uniform1i(this.at(name), unit)
    return this
  }
}

interface Buffers {
  accA: Target
  accB: Target
  mean: Target
  meanT: Target
  dev: Target
  devT: Target
  full: Target
}

interface HalfBuffers {
  a: Target
  b: Target
  st: Target
  stT: Target
  e1: Target
  e2: Target
}

export class FogPipeline {
  width = 0
  height = 0
  fog: FogReading | null = null

  private readonly gl: WebGLRenderingContext
  private readonly programs
  private readonly frameTex: WebGLTexture
  /** The frame the right way up. */
  private picture: WebGLTexture
  private turned: Target | null = null
  private b: Buffers | null = null
  private half: HalfBuffers | null = null
  private detector: Target | null = null
  private lane: Target | null = null
  /** Whether `full` holds the cleared picture of this frame. */
  private cleared = false
  private statPixels = new Uint8Array(0)
  private resetHistory = true
  private airlight = -1
  private frameNo = 0

  constructor(private readonly canvas: HTMLCanvasElement) {
    const gl = canvas.getContext('webgl', {
      alpha: false, antialias: false, depth: false, stencil: false, powerPreference: 'high-performance',
    })
    if (!gl) throw new Error('WebGL is not available')
    this.gl = gl
    const plain = (f: string) => new Program(gl, head + f)
    const toon = (f: string) => new Program(gl, head + toonHead + f)
    this.programs = {
      acc: plain(accumulateFrag), mean: plain(meanFrag), dev: plain(devFrag), blur: plain(blurFrag),
      dehaze: plain(dehazeFrag), copy: plain(copyFrag), turn: plain(turnFrag), tensor: plain(tensorFrag),
      bilateral: toon(bilateralFrag), dog: toon(dogFrag), flow: toon(flowFrag), toon: plain(toonFrag),
    }
    gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer())
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW)
    gl.enableVertexAttribArray(0)
    gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0)
    gl.disable(gl.DEPTH_TEST)
    gl.disable(gl.BLEND)
    this.frameTex = this.newTexture()
    this.picture = this.frameTex
  }

  /** Frees the GPU memory. The canvas cannot be used for another pipeline afterwards. */
  dispose() {
    this.gl.getExtension('WEBGL_lose_context')?.loseContext()
  }

  /** Forgets earlier frames. Call when the source changes. */
  reset() {
    this.resetHistory = true
    this.airlight = -1
    this.frameNo = 0
    this.fog = null
  }

  private newTexture() {
    const { gl } = this
    const tex = gl.createTexture()!
    gl.bindTexture(gl.TEXTURE_2D, tex)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE)
    return tex
  }

  private newTarget(w: number, h: number): Target {
    const { gl } = this
    const tex = this.newTexture()
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, w, h, 0, gl.RGBA, gl.UNSIGNED_BYTE, null)
    const fbo = gl.createFramebuffer()!
    gl.bindFramebuffer(gl.FRAMEBUFFER, fbo)
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, tex, 0)
    return { tex, fbo, w, h }
  }

  private free(targets: object | null) {
    for (const t of Object.values(targets ?? {}) as Target[]) {
      this.gl.deleteTexture(t.tex)
      this.gl.deleteFramebuffer(t.fbo)
    }
  }

  private resize(w: number, h: number) {
    if (this.b && w === this.width && h === this.height) return
    this.free(this.b)
    this.free(this.half)
    this.half = null
    this.free([this.lane, this.detector, this.turned].filter((t) => t !== null))
    this.lane = this.detector = this.turned = null
    this.width = this.canvas.width = w
    this.height = this.canvas.height = h
    const sw = Math.ceil(w / 8)
    const sh = Math.ceil(h / 8)
    this.b = {
      accA: this.newTarget(w, h), accB: this.newTarget(w, h), full: this.newTarget(w, h),
      mean: this.newTarget(sw, sh), meanT: this.newTarget(sw, sh),
      dev: this.newTarget(sw, sh), devT: this.newTarget(sw, sh),
    }
    this.statPixels = new Uint8Array(sw * sh * 4)
    this.reset()
  }

  private halfBuffers(): HalfBuffers {
    if (!this.half) {
      const make = () => this.newTarget(Math.ceil(this.width / 2), Math.ceil(this.height / 2))
      this.half = { a: make(), b: make(), st: make(), stT: make(), e1: make(), e2: make() }
    }
    return this.half
  }

  private draw(target: Target | null) {
    const { gl } = this
    gl.bindFramebuffer(gl.FRAMEBUFFER, target?.fbo ?? null)
    gl.viewport(0, 0, target?.w ?? this.width, target?.h ?? this.height)
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4)
  }

  private blur(a: Target, tmp: Target, passes = 2) {
    const p = this.programs.blur.use()
    for (let i = 0; i < passes; i++) {
      p.texture('uSrc', 0, a.tex).set('uDir', 1 / a.w, 0)
      this.draw(tmp)
      p.texture('uSrc', 0, tmp.tex).set('uDir', 0, 1 / a.h)
      this.draw(a)
    }
  }

  /** Uploads a frame, filters it and draws it to the canvas. `w` and `h` are the upright size. */
  render(source: FrameSource, w: number, h: number, o: FrameOptions) {
    const { gl, programs } = this
    this.resize(w, h)
    const b = this.b!

    gl.activeTexture(gl.TEXTURE0)
    gl.bindTexture(gl.TEXTURE_2D, this.frameTex)
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, true)
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, source)
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false)
    this.cleared = false
    this.picture = this.frameTex
    if (o.turn) {
      const [x, y] = AXES[o.turn]
      this.turned ??= this.newTarget(w, h)
      programs.turn.use().texture('uSrc', 0, this.frameTex).set('uX', ...x).set('uY', ...y)
      this.draw(this.turned)
      this.picture = this.turned.tex
    }

    // Average out sensor noise over several frames.
    programs.acc.use().texture('uFrame', 0, this.picture).texture('uPrev', 1, b.accA.tex)
      .set('uK', this.resetHistory ? 1 : 1 - o.params.nr)
    this.draw(b.accB)
    ;[b.accA, b.accB] = [b.accB, b.accA]
    this.resetHistory = false

    // Haze thickness, brightness and contrast around each point, at 1/8 size.
    programs.mean.use().texture('uSrc', 0, b.accA.tex).set('uTs', 1 / w, 1 / h)
    this.draw(b.mean)
    this.blur(b.mean, b.meanT)
    programs.dev.use().texture('uSrc', 0, b.accA.tex).texture('uMean', 1, b.mean.tex).set('uTs', 1 / w, 1 / h)
    this.draw(b.dev)
    this.blur(b.dev, b.devT)

    if (this.airlight < 0 || this.frameNo % STATS_EVERY === 0) this.readStats()
    this.frameNo++

    if (isNeutral(o.params)) {
      programs.copy.use().texture('uSrc', 0, this.picture)
      this.draw(null)
    } else if (o.params.toon > 0.5) {
      this.dehaze({ ...o.params, edge: 0 }, null, b.full)
      this.cartoon(o)
    } else {
      this.dehaze(o.params, o, null)
    }
  }

  private dehaze(params: Params, compare: FrameOptions | null, target: Target | null) {
    const b = this.b!
    const p = this.programs.dehaze.use()
      .texture('uAcc', 0, b.accA.tex).texture('uRaw', 1, this.picture)
      .texture('uMean', 2, b.mean.tex).texture('uDev', 3, b.dev.tex)
      .set('uTs', 1 / this.width, 1 / this.height).set('uA', this.airlight)
    for (const key of DEHAZE_KEYS) p.set(`p_${key}`, params[key])
    this.setCompare(p, compare)
    this.draw(target)
  }

  private setCompare(p: Program, o: FrameOptions | null) {
    p.set('uCompare', o?.compare ? 1 : 0).set('uSplit', o?.split ?? 0).set('uLineW', o?.lineWidth ?? 0)
  }

  private cartoon(o: FrameOptions) {
    const { programs } = this
    const { params } = o
    const h = this.halfBuffers()
    const tx = 1 / h.a.w
    const ty = 1 / h.a.h
    programs.copy.use().texture('uSrc', 0, this.b!.full.tex)
    this.draw(h.a)
    programs.tensor.use().texture('uSrc', 0, h.a.tex).set('uTs', tx, ty)
    this.draw(h.st)
    this.blur(h.st, h.stT, 1)
    const bi = programs.bilateral.use().set('uTs', tx, ty).set('uSr', 0.03 + 0.22 * params.abst)
    for (let i = 0; i < 3; i++) {
      bi.texture('uSrc', 0, h.a.tex).texture('uST', 1, h.st.tex).set('uAlong', 0)
      this.draw(h.b)
      bi.texture('uSrc', 0, h.b.tex).texture('uST', 1, h.st.tex).set('uAlong', 1)
      this.draw(h.a)
    }
    programs.dog.use().texture('uSrc', 0, h.a.tex).texture('uST', 1, h.st.tex).set('uTs', tx, ty)
    this.draw(h.e1)
    programs.flow.use().texture('uSrc', 0, h.e1.tex).texture('uST', 1, h.st.tex).set('uTs', tx, ty)
    this.draw(h.e2)
    const t = programs.toon.use().texture('uBase', 0, h.a.tex).texture('uEdge', 1, h.e2.tex)
      .texture('uRaw', 2, this.picture)
      .set('p_levels', Math.max(2, Math.round(params.levels)))
      .set('p_ink', params.ink).set('p_edge', params.edge).set('p_mono', params.mono)
    this.setCompare(t, o)
    this.draw(null)
  }

  /** Estimates the fog's own brightness and how thick it is. */
  private readStats() {
    const { gl } = this
    const { fbo, w, h } = this.b!.mean
    gl.bindFramebuffer(gl.FRAMEBUFFER, fbo)
    gl.readPixels(0, 0, w, h, gl.RGBA, gl.UNSIGNED_BYTE, this.statPixels)
    this.fog = measureFog(this.statPixels, w, h)
    const estimate = Math.max(0.25, this.fog.airlight)
    this.airlight = this.airlight < 0 ? estimate : 0.8 * this.airlight + 0.2 * estimate
  }

  /**
   * The last frame for the object detector and the sign reader. In fog it is always the strongly
   * cleared picture, whatever mode is on screen, because they miss most things in the raw one.
   */
  private searchable(): Target {
    if ((this.fog?.density ?? 0) <= 0.15) return this.b!.accA
    if (!this.cleared) this.dehaze({ ...PRESETS.dense, sat: 1 }, null, this.b!.full)
    this.cleared = true
    return this.b!.full
  }

  signFrame(): SignFrame | null {
    if (!this.b || this.airlight < 0) return null
    const { gl } = this
    const source = this.searchable()
    gl.bindFramebuffer(gl.FRAMEBUFFER, source.fbo)
    const pixels = new Uint8Array(this.width * this.height * 4)
    gl.readPixels(0, 0, this.width, this.height, gl.RGBA, gl.UNSIGNED_BYTE, pixels)
    return { pixels, width: this.width, height: this.height, cleared: source !== this.b.accA }
  }

  /** A small brightness picture for the lane finder. Leaves blue out, so yellow lines stand out too. */
  laneFrame(): GreyPicture | null {
    if (!this.b || this.airlight < 0) return null
    const { gl, programs } = this
    const source = this.searchable().tex
    const half = this.halfBuffers()
    programs.copy.use().texture('uSrc', 0, source)
    this.draw(half.a)
    const s = Math.min(1, LANE_SIDE / Math.max(this.width, this.height))
    this.lane ??= this.newTarget(Math.round(this.width * s), Math.round(this.height * s))
    const { w, h } = this.lane
    programs.copy.texture('uSrc', 0, half.a.tex)
    this.draw(this.lane)
    const pixels = new Uint8Array(w * h * 4)
    gl.readPixels(0, 0, w, h, gl.RGBA, gl.UNSIGNED_BYTE, pixels)
    const data = new Uint8Array(w * h)
    for (let y = 0; y < h; y++) {
      for (let x = 0, i = (h - 1 - y) * w * 4, o = y * w; x < w; x++, i += 4) data[o + x] = (pixels[i] + pixels[i + 1]) >> 1
    }
    return { data, width: w, height: h }
  }

  /** The picture with its long side `size` pixels, and grey padding to a multiple of `step`. */
  detectorFrame(size: number, step: number): DetectorFrame | null {
    if (!this.b || this.airlight < 0) return null
    const { gl, programs } = this
    const source = this.searchable().tex
    // Halve first, so fine detail is averaged rather than skipped.
    const half = this.halfBuffers()
    programs.copy.use().texture('uSrc', 0, source)
    this.draw(half.a)

    const scale = size / Math.max(this.width, this.height)
    const w = Math.round(this.width * scale)
    const h = Math.round(this.height * scale)
    const width = Math.ceil(w / step) * step
    const height = Math.ceil(h / step) * step
    this.detector ??= this.newTarget(width, height)
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.detector.fbo)
    gl.clearColor(114 / 255, 114 / 255, 114 / 255, 1)
    gl.clear(gl.COLOR_BUFFER_BIT)
    // Rows come back bottom first; the worker flips them.
    gl.viewport(0, height - h, w, h)
    programs.copy.texture('uSrc', 0, half.a.tex)
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4)
    const pixels = new Uint8Array(width * height * 4)
    gl.readPixels(0, 0, width, height, gl.RGBA, gl.UNSIGNED_BYTE, pixels)
    return { pixels, width, height, scale }
  }
}
