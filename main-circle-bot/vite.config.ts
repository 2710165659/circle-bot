import { fileURLToPath } from 'node:url'
import { defineConfig, loadEnv } from 'vite'
import vue from '@vitejs/plugin-vue'
import tailwindcss from '@tailwindcss/vite'
import { listenHost, publicOrigin } from './server/http/publicOrigin.js'

const projectRoot = fileURLToPath(new URL('../', import.meta.url))

export default defineConfig(({ mode }) => ({
  root: fileURLToPath(new URL('./ui', import.meta.url)),
  plugins: [vue(), tailwindcss()],
  server: {
    host: listenHost,
    allowedHosts: publicOrigin ? [publicOrigin.hostname] : [],
    strictPort: true,
    fs: { allow: ['ui', 'shared', 'node_modules'].map(directory => fileURLToPath(new URL(directory, import.meta.url))) },
    proxy: {
      '/api': {
        target: `http://127.0.0.1:${(process.env.CIRCLE_UI_PORT ?? loadEnv(mode, projectRoot, 'CIRCLE_').CIRCLE_UI_PORT) ?? 3000}`,
        changeOrigin: false,
      },
      '/live': {
        target: `ws://127.0.0.1:${(process.env.CIRCLE_UI_PORT ?? loadEnv(mode, projectRoot, 'CIRCLE_').CIRCLE_UI_PORT) ?? 3000}`,
        ws: true,
      },
    },
  },
  build: {
    outDir: '../dist/web',
    emptyOutDir: true,
    rollupOptions: { output: { entryFileNames: 'assets/console.js', assetFileNames: 'assets/console[extname]' } },
  },
}))
