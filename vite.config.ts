import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'

// These let the object detector use several CPU cores. On Hostinger, public/.htaccess sets them.
const isolation = {
  'Cross-Origin-Opener-Policy': 'same-origin',
  'Cross-Origin-Embedder-Policy': 'require-corp',
}

export default defineConfig({
  plugins: [react()],
  server: { headers: isolation },
  preview: { headers: isolation },
  worker: { format: 'es' },
  optimizeDeps: { exclude: ['onnxruntime-web'] },
  // Use the detector runtime as its own cacheable file instead of a second copy inside the worker.
  resolve: { conditions: ['onnxruntime-web-use-extern-wasm', 'module', 'browser', 'development|production'] },
})
