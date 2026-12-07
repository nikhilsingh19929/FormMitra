import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'
import { resolve } from 'path'
import { copyFileSync, existsSync, mkdirSync, readFileSync, readdirSync, unlinkSync, writeFileSync } from 'fs'
import { createHash } from 'node:crypto'
import { transformSync } from 'esbuild'

const TESSERACT_ASSET_MAP = {
  'worker.min.js': ['node_modules/tesseract.js/dist/worker.min.js', 'application/javascript'],
  'tesseract-core-lstm.wasm.js': ['node_modules/tesseract.js-core/tesseract-core-lstm.wasm.js', 'application/javascript'],
  'tesseract-core-lstm.wasm': ['node_modules/tesseract.js-core/tesseract-core-lstm.wasm', 'application/wasm'],
  'eng.traineddata.gz': ['node_modules/@tesseract.js-data/eng/4.0.0_best_int/eng.traineddata.gz', 'application/gzip'],
  'hin.traineddata.gz': ['node_modules/@tesseract.js-data/hin/4.0.0_best_int/hin.traineddata.gz', 'application/gzip'],
}

function copyRuntimeAssets(isExt) {
  return {
    name: 'copy-runtime-assets',
    configureServer(server) {
      // Serve local Tesseract worker/WASM/traineddata assets directly during `vite dev` too
      server.middlewares.use('/tesseract', (req, res, next) => {
        const cleanName = String(req.url || '').replace(/^\//, '').split('?')[0]
        const hit = TESSERACT_ASSET_MAP[cleanName]
        if (!hit) return next()
        const full = resolve(__dirname, hit[0])
        if (!existsSync(full)) return next()
        res.setHeader('Content-Type', hit[1])
        res.end(readFileSync(full))
      })
    },
    closeBundle() {
      const targetDir = resolve(__dirname, isExt ? 'dist-extension' : 'dist')
      if (!existsSync(targetDir)) mkdirSync(targetDir, { recursive: true })

      // Copy Tesseract worker & WASM core locally (MV3 CSP safe)
      const tessDir = resolve(targetDir, 'tesseract')
      if (!existsSync(tessDir)) mkdirSync(tessDir, { recursive: true })

      for (const [name, [relPath]] of Object.entries(TESSERACT_ASSET_MAP)) {
        const src = resolve(__dirname, relPath)
        if (!existsSync(src)) throw new Error(`Required offline runtime asset missing: ${relPath}`)
        copyFileSync(src, resolve(tessDir, name))
      }

      if (!isExt) {
        // Stamp build-specific cache version into dist/sw.js so stale offline assets never linger
        const swDest = resolve(targetDir, 'sw.js')
        if (existsSync(swDest)) {
          const stamp = Date.now().toString(36)
          const assets = []
          const collect = (dir, prefix = '') => {
            for (const item of readdirSync(dir, { withFileTypes: true })) {
              const rel = `${prefix}${item.name}`
              if (item.isDirectory()) collect(resolve(dir, item.name), `${rel}/`)
              else if (!['sw.js', 'index.html', 'manifest.webmanifest', 'fm-gate-94k7x.html'].includes(rel) && !rel.endsWith('.apk') && !rel.endsWith('.zip')) {
                assets.push({ url: `/${rel}`, revision: createHash('sha256').update(readFileSync(resolve(dir, item.name))).digest('hex') })
              }
            }
          }
          collect(targetDir)
          const swCode = readFileSync(swDest, 'utf8').replace(/__FM_BUILD_VERSION__/g, stamp)
            .replace("'__FM_PRECACHE_ASSETS__'", JSON.stringify(assets))
          writeFileSync(swDest, swCode, 'utf8')
        }
        return
      }

      // Keep web-only PWA files and installer archives out of the Chrome extension bundle
      for (const webOnly of ['manifest.webmanifest', 'sw.js', 'fm-gate-94k7x.html', 'formmitra-mobile.apk', 'formmitra-extension.zip']) {
        const stale = resolve(targetDir, webOnly)
        if (existsSync(stale)) unlinkSync(stale)
      }
      for (const file of ['manifest.json', 'background.js', 'content.js', 'whatsappContent.js', 'websiteBridge.js']) {
        const src = resolve(__dirname, 'extension', file)
        const dest = resolve(targetDir, file)
        if (!existsSync(src)) continue
        if (file.endsWith('.js')) {
          try {
            const minified = transformSync(readFileSync(src, 'utf8'), { minify: true, loader: 'js', legalComments: 'none' })
            writeFileSync(dest, minified.code, 'utf8')
            continue
          } catch {
            // Fall back to direct copy if esbuild transform unavailable
          }
        }
        copyFileSync(src, dest)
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
    esbuild: {
      drop: ['debugger'],
      pure: ['console.log', 'console.debug', 'console.info'],
    },
    build: {
      outDir: isExt ? 'dist-extension' : 'dist',
      emptyOutDir: true,
      sourcemap: false,
      minify: 'esbuild',
      rollupOptions: {
        input: isExt
          ? { main: resolve(__dirname, 'index.html') }
          : {
              main: resolve(__dirname, 'index.html'),
              opsGate: resolve(__dirname, 'fm-gate-94k7x.html'),
            },
      },
    },
  }
})
