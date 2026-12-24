/// <reference lib="webworker" />
import * as ort from 'onnxruntime-web/wasm'
import { findBoxes, findInput, flipRows, readInput, READ_SIZE, readSigns } from './signnet'
import type { FromSignWorker, ToSignWorker } from './signreader'

const post = (message: FromSignWorker) => self.postMessage(message)
let find: ort.InferenceSession | null = null
let read: ort.InferenceSession | null = null

self.onmessage = async ({ data }: MessageEvent<ToSignWorker>) => {
  try {
    if (data.type === 'load') {
      ort.env.wasm.wasmPaths = data.runtime
      // Leaves most cores to the object detector and the picture itself.
      ort.env.wasm.numThreads = self.crossOriginIsolated && navigator.hardwareConcurrency > 4 ? 2 : 1
      const options = { executionProviders: ['wasm'] }
      find = await ort.InferenceSession.create(data.find, options)
      read = await ort.InferenceSession.create(data.read, options)
      post({ type: 'ready' })
    } else if (find && read) {
      const picture = flipRows(data.pixels, data.width, data.height)
      const small = findInput(picture)
      const cells = await find.run({
        picture: new ort.Tensor('float32', small.values, [1, small.height, small.width, 3]),
      })
      const boxes = findBoxes(cells.cells.data as Float32Array, small.width / 4, small.height / 4, small.scale)
      if (!boxes.length) return post({ type: 'result', signs: [] })
      const crops = readInput(picture, boxes)
      const names = await read.run({
        crops: new ort.Tensor('float32', crops, [boxes.length, READ_SIZE, READ_SIZE, 3]),
      })
      const scores = names.scores.data as Float32Array
      post({ type: 'result', signs: readSigns(scores, crops, boxes, picture, data.cleared) })
    }
  } catch (e) {
    post({ type: 'error', message: e instanceof Error ? e.message : String(e) })
  }
}
