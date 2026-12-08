import { realpathSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';
import { VitePWA } from 'vite-plugin-pwa';

export default defineConfig({
  // The real path of this folder (D51). On Windows, a shell started in `c:\…` gives the app's own
  // files a lowercase drive letter, while packages reached through workspace symlinks (such as
  // @knitpad/shared) resolve to `C:\…`. Vite then bundles Yjs twice and Yjs's type checks fail.
  // The native real path has the canonical case; elsewhere it is this folder unchanged.
  root: realpathSync.native(fileURLToPath(new URL('.', import.meta.url))),
  // One .env at the repo root serves both apps. Only VITE_* variables reach the client bundle.
  envDir: '../../',
  // `window.__knitpad` for end-to-end tests (D44): only when KNITPAD_TEST_HOOK=1 at build time.
  define: { __KNITPAD_TEST_HOOK__: JSON.stringify(process.env['KNITPAD_TEST_HOOK'] === '1') },
  plugins: [
    react(),
    tailwindcss(),
    VitePWA({
      // 'prompt': a new version waits until the user accepts, so an update never
      // reloads the page mid-edit. M1 adds the in-app update prompt.
      registerType: 'prompt',
      // The app registers the service worker itself through `virtual:pwa-register/react`
      // (src/features/pwa), which also drives the update prompt.
      injectRegister: false,
      includeAssets: ['favicon.svg', 'favicon.ico', 'apple-touch-icon-180x180.png'],
      manifest: {
        name: 'knitpad',
        short_name: 'knitpad',
        description: 'Local-first collaborative notes and boards.',
        theme_color: '#1c1917',
        background_color: '#1c1917',
        display: 'standalone',
        start_url: '/',
        // Generated from public/icon.svg by `npm run icons` (pwa-assets.config.ts, D21).
        icons: [
          { src: 'pwa-64x64.png', sizes: '64x64', type: 'image/png' },
          { src: 'pwa-192x192.png', sizes: '192x192', type: 'image/png' },
          { src: 'pwa-512x512.png', sizes: '512x512', type: 'image/png' },
          {
            src: 'maskable-icon-512x512.png',
            sizes: '512x512',
            type: 'image/png',
            purpose: 'maskable',
          },
          { src: 'icon.svg', sizes: 'any', type: 'image/svg+xml', purpose: 'any' },
        ],
      },
      workbox: {
        globPatterns: ['**/*.{js,css,html,svg,png,ico,woff2}'],
        // The WebGPU runtime is only for the benchmark (D56); the app runs search on WebAssembly.
        globIgnores: ['**/ort.webgpu.bundle*'],
        navigateFallback: 'index.html',
        runtimeCaching: [
          {
            // Search's model files and the runtime's WebAssembly (M6, D58): 20 MB gzipped, so
            // cached the first time search fetches them rather than on install. Their URLs
            // change with their content (a commit or a hash), so the cached copy is always right.
            // Same origin only: Workbox matches a cross-origin URL only from its first character.
            urlPattern: /\/(?:models\/|assets\/ort-wasm[^/]*\.wasm$)/,
            handler: 'CacheFirst',
            options: {
              cacheName: 'knitpad-search-model',
              expiration: { maxEntries: 16 },
              cacheableResponse: { statuses: [200] },
            },
          },
        ],
      },
    }),
  ],
  // The search worker (M6) loads the ONNX runtime with dynamic imports, which needs ES workers.
  worker: { format: 'es' },
  // onnxruntime-web finds its WebAssembly next to its own module (`import.meta.url`), which
  // pre-bundling would break in dev.
  optimizeDeps: { exclude: ['onnxruntime-web'] },
  server: { port: 5173, strictPort: true },
  preview: { port: 4173, strictPort: true },
  build: { sourcemap: true },
});
