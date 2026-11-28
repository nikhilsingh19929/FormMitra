import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'
import { resolve } from 'path'
import { copyFileSync, existsSync, mkdirSync } from 'fs'

function copyRuntimeAssets(isExt) {
  return {
    name: 'copy-runtime-assets',
    closeBundle() {
      const targetDir = resolve(__dirname, isExt ? 'dist-extension' : 'dist')
      if (!existsSync(targetDir)) mkdirSync(targetDir, { recursive: true })

      // Copy Tesseract worker & WASM core locally (MV3 CSP safe)
      const tessDir = resolve(targetDir, 'tesseract')
      if (!existsSync(tessDir)) mkdirSync(tessDir, { recursive: true })

      const tessFiles = [
        [resolve(__dirname, 'node_modules/tesseract.js/dist/worker.min.js'), 'worker.min.js'],
        [resolve(__dirname, 'node_modules/tesseract.js-core/tesseract-core-lstm.wasm.js'), 'tesseract-core-lstm.wasm.js'],
        [resolve(__dirname, 'node_modules/tesseract.js-core/tesseract-core-lstm.wasm'), 'tesseract-core-lstm.wasm'],
        [resolve(__dirname, 'node_modules/@tesseract.js-data/eng/4.0.0_best_int/eng.traineddata.gz'), 'eng.traineddata.gz'],
      ]
      for (const [src, name] of tessFiles) {
        if (existsSync(src)) copyFileSync(src, resolve(tessDir, name))
      }

      if (!isExt) return
      for (const file of ['manifest.json', 'background.js', 'content.js']) {
        const src = resolve(__dirname, 'extension', file)
        if (existsSync(src)) {
          copyFileSync(src, resolve(targetDir, file))
        }
      }
    },
  }
}

export default defineConfig(({ mode }) => {
  const isExt = mode === 'extension'
  return {
    server: { proxy: { '/api/read-document': 'http://127.0.0.1:8787' } },
    plugins: [react(), tailwindcss(), copyRuntimeAssets(isExt)],
    base: isExt ? './' : '/',
    build: {
      outDir: isExt ? 'dist-extension' : 'dist',
      emptyOutDir: true,
      sourcemap: false,
      minify: 'esbuild',
      rollupOptions: {
        input: {
          main: resolve(__dirname, 'index.html'),
        },
      },
    },
  }
})
