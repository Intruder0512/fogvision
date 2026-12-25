import runtimeMjs from 'onnxruntime-web/ort-wasm-simd-threaded.mjs?url'
import runtimeWasm from 'onnxruntime-web/ort-wasm-simd-threaded.wasm?url'
import type { DetectorFrame } from './pipeline'
import type { Detection } from './tracker'
import type { InputSizes } from './yolox'

export type ModelId = 'fast' | 'accurate'

export type ToWorker =
  | { type: 'load'; model: string; runtime: { mjs: string; wasm: string } }
  | { type: 'detect'; id: number; pixels: Uint8Array<ArrayBuffer>; minScore: number } & InputSizes
export type FromWorker =
  | { type: 'ready' }
  | { type: 'result'; id: number; detections: Detection[]; ms: number }
  | { type: 'error'; message: string }

const FILES: Record<ModelId, string> = { fast: 'yolox_nano_any.onnx', accurate: 'yolox_tiny_any.onnx' }
const MIN_SCORE = 0.35

/** Runs the object detector in a worker, one picture at a time, so the live view never waits. */
export class Detector {
  ready = false
  private busy = false
  private id = 0
  private readonly worker: Worker

  constructor(model: ModelId, on: {
    ready: () => void
    result: (detections: Detection[], id: number, ms: number) => void
    error: (message: string) => void
  }) {
    this.worker = new Worker(new URL('./detector.worker.ts', import.meta.url), { type: 'module' })
    this.worker.onmessage = ({ data }: MessageEvent<FromWorker>) => {
      if (data.type === 'ready') {
        this.ready = true
        on.ready()
      } else if (data.type === 'result') {
        this.busy = false
        on.result(data.detections, data.id, data.ms)
      } else {
        on.error(data.message)
      }
    }
    this.worker.onerror = (e) => on.error(e.message || 'The detector could not start')
    const absolute = (path: string) => new URL(path, location.href).href
    this.send({
      type: 'load',
      model: absolute(`${import.meta.env.BASE_URL}models/${FILES[model]}`),
      runtime: { mjs: absolute(runtimeMjs), wasm: absolute(runtimeWasm) },
    })
  }

  get idle() {
    return this.ready && !this.busy
  }

  /** Returns an id that comes back with the result. */
  detect(frame: DetectorFrame, width: number, height: number): number {
    this.busy = true
    this.send({
      type: 'detect', id: ++this.id, pixels: frame.pixels, minScore: MIN_SCORE,
      inputWidth: frame.width, inputHeight: frame.height, width: width * frame.scale, height: height * frame.scale,
    }, [frame.pixels.buffer])
    return this.id
  }

  private send(message: ToWorker, transfer: Transferable[] = []) {
    this.worker.postMessage(message, transfer)
  }

  dispose() {
    this.worker.terminate()
  }
}
