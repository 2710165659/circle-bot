import { fileURLToPath } from 'node:url'
import { defineConfig, loadEnv } from 'vite'
import vue from '@vitejs/plugin-vue'
import tailwindcss from '@tailwindcss/vite'

const projectRoot = fileURLToPath(new URL('../', import.meta.url))

export default defineConfig(({ mode }) => {
  const port = process.env.CIRCLE_UI_PORT ?? loadEnv(mode, projectRoot, 'CIRCLE_').CIRCLE_UI_PORT ?? 3000
  const target = `http://127.0.0.1:${port}`
  return {
    root: fileURLToPath(new URL('./ui', import.meta.url)),
    plugins: [vue(), tailwindcss()],
    server: {
      host: '127.0.0.1',
      strictPort: true,
      fs: { allow: ['ui', 'shared', 'node_modules'].map(directory => fileURLToPath(new URL(directory, import.meta.url))) },
      proxy: {
        '/api': { target },
        '/dsh': { target, ws: true },
        '/live': { target, ws: true },
      },
    },
    build: {
      outDir: '../dist/web',
      emptyOutDir: true,
      rollupOptions: { output: { entryFileNames: 'assets/console.js', assetFileNames: 'assets/console[extname]' } },
    },
  }
})
