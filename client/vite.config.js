import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import tailwindcss from 'tailwindcss'
import autoprefixer from 'autoprefixer'

// Dev and VPS both serve the app and the API from one origin:
//   dev: Vite proxies /api, /uploads, /socket.io to the backend on 127.0.0.1:5000
//   VPS: nginx serves ../frontend and proxies the same paths to the backend
const BACKEND = process.env.BACKEND_URL || 'http://127.0.0.1:5000'

export default defineConfig({
  plugins: [react()],
  css: {
    postcss: {
      plugins: [
        tailwindcss(),
        autoprefixer(),
      ],
    },
  },
  build: {
    // Built site goes to <project>/frontend, the folder nginx serves on the VPS.
    outDir: '../frontend',
    emptyOutDir: true,
  },
  server: {
    host: '0.0.0.0',
    port: 3000,
    proxy: {
      '/api': { target: BACKEND, changeOrigin: true },
      '/uploads': { target: BACKEND, changeOrigin: true },
      '/socket.io': { target: BACKEND, ws: true, changeOrigin: true },
    },
  },
})
