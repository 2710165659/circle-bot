import { fileURLToPath } from 'node:url'
import { defineConfig } from 'vite'
import vue from '@vitejs/plugin-vue'
import tailwindcss from '@tailwindcss/vite'

export default defineConfig({
  root: fileURLToPath(new URL('./ui', import.meta.url)),
  plugins: [vue(), tailwindcss()],
  build: {
    outDir: '../dist/web',
    emptyOutDir: true,
    rollupOptions: { output: { entryFileNames: 'assets/console.js', assetFileNames: 'assets/console[extname]' } },
  },
})
