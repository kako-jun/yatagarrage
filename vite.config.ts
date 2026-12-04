import { defineConfig } from 'vite'

// ビルド日 (JST, UTC+9)。ビルド時に 1 度だけ決まり、同日の複数ビルドは同じ表記。手動更新は不要。
const buildDate = new Date(Date.now() + 9 * 60 * 60 * 1000).toISOString().slice(0, 10)

export default defineConfig({
  base: '/',
  define: {
    __BUILD_DATE__: JSON.stringify(buildDate),
  },
  build: {
    target: 'esnext',
    outDir: 'dist',
    sourcemap: true,
  },
  server: {
    port: 3000,
  },
})
