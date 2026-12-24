import runtimeMjs from 'onnxruntime-web/ort-wasm-simd-threaded.mjs?url'
import runtimeWasm from 'onnxruntime-web/ort-wasm-simd-threaded.wasm?url'
import type { SignFrame } from './pipeline'
import type { SignSighting } from './signs'

export type ToSignWorker =
  | { type: 'load'; find: string; read: string; runtime: { mjs: string; wasm: string } }
  | ({ type: 'read' } & SignFrame)
export type FromSignWorker =
  | { type: 'ready' }
  | { type: 'result'; signs: SignSighting[] }
  | { type: 'error'; message: string }

/** Finds and reads road signs in a worker, one picture at a time. */
export class SignReader {
  private ready = false
  private busy = false
  private readonly worker: Worker

  constructor(on: {
    ready: () => void
    result: (signs: SignSighting[]) => void
    error: (message: string) => void
  }) {
    this.worker = new Worker(new URL('./signs.worker.ts', import.meta.url), { type: 'module' })
    this.worker.onmessage = ({ data }: MessageEvent<FromSignWorker>) => {
      if (data.type === 'ready') {
        this.ready = true
        on.ready()
      } else if (data.type === 'result') {
        this.busy = false
        on.result(data.signs)
      } else {
        on.error(data.message)
      }
    }
    this.worker.onerror = (e) => on.error(e.message || 'The sign reader could not start')
    const absolute = (path: string) => new URL(path, location.href).href
    const models = `${import.meta.env.BASE_URL}models/`
    this.send({
      type: 'load', find: absolute(`${models}signs_find.onnx`), read: absolute(`${models}signs_read.onnx`),
      runtime: { mjs: absolute(runtimeMjs), wasm: absolute(runtimeWasm) },
    })
  }

  get idle() {
    return this.ready && !this.busy
  }

  read(frame: SignFrame) {
    this.busy = true
    this.send({ type: 'read', ...frame }, [frame.pixels.buffer])
  }

  private send(message: ToSignWorker, transfer: Transferable[] = []) {
    this.worker.postMessage(message, transfer)
  }

  dispose() {
    this.worker.terminate()
  }
}
