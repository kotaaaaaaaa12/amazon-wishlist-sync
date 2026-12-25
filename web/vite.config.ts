import tailwindcss from '@tailwindcss/vite'
import react from '@vitejs/plugin-react'
import { fileURLToPath } from 'node:url'
import { defineConfig } from 'vite'

// Production build: hashed assets into ../public (Cloudflare Workers Static
// Assets directory, see wrangler.jsonc). emptyOutDir clears stale hashed
// assets from previous builds; ads.txt, icons, manifest and sw.js survive
// every build because they are sourced from web/public/ (PNG icons are
// preserved across the build by scripts/build-web.mjs).
export default defineConfig({
  plugins: [react(), tailwindcss()],
  resolve: {
    alias: {
      '@': fileURLToPath(new URL('./src', import.meta.url)),
    },
  },
  build: {
    outDir: '../public',
    emptyOutDir: true,
  },
})
