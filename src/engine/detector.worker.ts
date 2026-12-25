/// <reference lib="webworker" />
import * as ort from 'onnxruntime-web/wasm'
import { decode, toInput } from './yolox'
import type { FromWorker, ToWorker } from './detector'

const post = (message: FromWorker) => self.postMessage(message)
let session: ort.InferenceSession | null = null

self.onmessage = async ({ data }: MessageEvent<ToWorker>) => {
  try {
    if (data.type === 'load') {
      ort.env.wasm.wasmPaths = data.runtime
      // More than one thread needs the isolation headers in public/.htaccess.
      ort.env.wasm.numThreads = self.crossOriginIsolated
        ? Math.min(4, Math.max(1, navigator.hardwareConcurrency - 2)) : 1
      session = await ort.InferenceSession.create(data.model, { executionProviders: ['wasm'] })
      post({ type: 'ready' })
    } else if (session) {
      const started = performance.now()
      const input = new ort.Tensor('float32', toInput(data.pixels, data.inputWidth, data.inputHeight),
        [1, 3, data.inputHeight, data.inputWidth])
      const result = await session.run({ images: input })
      const raw = result.output.data as Float32Array
      const detections = decode(raw, data, data.minScore)
      post({ type: 'result', id: data.id, detections, ms: performance.now() - started })
    }
  } catch (e) {
    post({ type: 'error', message: e instanceof Error ? e.message : String(e) })
  }
}
