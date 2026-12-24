import react from '@vitejs/plugin-react'
import { defineConfig, loadEnv } from 'vite'
import { VitePWA } from 'vite-plugin-pwa'

export default defineConfig(({ command, mode }) => {
  const env = loadEnv(mode, process.cwd(), 'VITE_')
  if (command === 'build' && mode !== 'emulator' && !env.VITE_FIREBASE_API_KEY) {
    throw new Error('Missing Firebase settings. Copy .env.example to .env.local and fill it in.')
  }
  return {
    plugins: [
      react(),
      VitePWA({
        registerType: 'autoUpdate',
        injectRegister: 'script-defer',
        workbox: {
          globPatterns: ['**/*.{js,css,html,svg,png,webp,woff2}'],
          cleanupOutdatedCaches: true,
          clientsClaim: true,
          skipWaiting: true,
        },
        manifest: {
          id: '/',
          name: 'Poof',
          short_name: 'Poof',
          description: 'A to-do list that disappears.',
          start_url: '/',
          display: 'standalone',
          background_color: '#F3FBFF',
          theme_color: '#F3FBFF',
          icons: [
            { src: '/icons/icon-192.png', sizes: '192x192', type: 'image/png' },
            { src: '/icons/icon-512.png', sizes: '512x512', type: 'image/png' },
            { src: '/icons/icon-maskable-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
          ],
        },
      }),
    ],
    build: { chunkSizeWarningLimit: 1000 },
  }
})
