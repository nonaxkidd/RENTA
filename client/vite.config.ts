import { readFileSync } from 'node:fs'
import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import { VitePWA } from 'vite-plugin-pwa'

const packageJson = JSON.parse(readFileSync(new URL('./package.json', import.meta.url), 'utf8')) as { version?: string }
const APP_VERSION = packageJson.version ?? '0.0.0'

const DAY = 24 * 60 * 60

// https://vite.dev/config/
export default defineConfig({
  define: {
    __APP_VERSION__: JSON.stringify(APP_VERSION),
    __BUILD_TIME__: JSON.stringify(new Date().toISOString()),
  },
  plugins: [
    react(),
    VitePWA({
      // Updates wait for the user: PwaUpdatePrompt shows "A new version of RENTA is available — Reload".
      registerType: 'prompt',
      // Registration happens in components/PwaUpdatePrompt.tsx (virtual:pwa-register/react).
      injectRegister: false,
      includeAssets: ['favicon.svg', 'apple-touch-icon.png', 'push-sw.js'],
      manifest: {
        id: '/',
        name: 'RENTA',
        short_name: 'RENTA',
        description: 'Find and list long-term rentals in Calapan City.',
        lang: 'en',
        dir: 'ltr',
        theme_color: '#245b43',
        background_color: '#f7f8f5',
        display: 'standalone',
        orientation: 'any',
        start_url: '/?source=pwa',
        scope: '/',
        categories: ['lifestyle', 'business'],
        icons: [
          { src: 'pwa-192.png', sizes: '192x192', type: 'image/png', purpose: 'any' },
          { src: 'pwa-512.png', sizes: '512x512', type: 'image/png', purpose: 'any' },
          { src: 'pwa-maskable-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
        ],
        // Both paths are redirect routes in App.tsx (signed-out users land on /login).
        shortcuts: [
          {
            name: 'Settings',
            short_name: 'Settings',
            url: '/settings',
            icons: [{ src: 'pwa-192.png', sizes: '192x192', type: 'image/png' }],
          },
          {
            name: 'Notifications',
            short_name: 'Notifications',
            url: '/notifications',
            icons: [{ src: 'pwa-192.png', sizes: '192x192', type: 'image/png' }],
          },
        ],
      },
      workbox: {
        globPatterns: ['**/*.{js,css,html,svg,png,ico,webmanifest}'],
        navigateFallback: '/index.html',
        // API calls are never answered with the app shell.
        navigateFallbackDenylist: [/^\/api\//],
        cleanupOutdatedCaches: true,
        clientsClaim: true,
        // Push + notificationclick handlers (public/push-sw.js).
        importScripts: ['push-sw.js'],
        // Only PUBLIC, unauthenticated GET data is cached. Nothing under /api/v1/auth, /me, /admin,
        // /superadmin, /reservations, /payments, /notifications, /verification or /reviews/mine ever
        // matches these patterns. urlPattern functions are serialized into sw.js, so they must be
        // self-contained (no outer variables). Pathnames are matched on any origin so a separately
        // hosted API (VITE_API_URL) is covered too.
        runtimeCaching: [
          {
            urlPattern: ({ url, request }) =>
              request.method === 'GET' &&
              (/^\/api\/v1\/listings$/.test(url.pathname) ||
                /^\/api\/v1\/listings\/barangays$/.test(url.pathname) ||
                /^\/api\/v1\/listings\/[a-f0-9]{24}$/.test(url.pathname) ||
                /^\/api\/v1\/reviews\/listing\/[a-f0-9]{24}$/.test(url.pathname)),
            handler: 'NetworkFirst',
            method: 'GET',
            options: {
              cacheName: 'renta-public-listings',
              networkTimeoutSeconds: 6,
              cacheableResponse: { statuses: [200] },
              expiration: { maxEntries: 150, maxAgeSeconds: 7 * DAY, purgeOnQuotaError: true },
            },
          },
          {
            urlPattern: ({ url, request }) => request.method === 'GET' && /^\/api\/v1\/settings\/public$/.test(url.pathname),
            handler: 'StaleWhileRevalidate',
            method: 'GET',
            options: {
              cacheName: 'renta-public-settings',
              cacheableResponse: { statuses: [200] },
              expiration: { maxEntries: 2, maxAgeSeconds: 30 * DAY, purgeOnQuotaError: true },
            },
          },
          {
            urlPattern: ({ url, request }) => request.method === 'GET' && url.pathname.startsWith('/api/v1/media/listings/'),
            handler: 'CacheFirst',
            method: 'GET',
            options: {
              cacheName: 'renta-listing-photos',
              cacheableResponse: { statuses: [0, 200] },
              expiration: { maxEntries: 200, maxAgeSeconds: 30 * DAY, purgeOnQuotaError: true },
            },
          },
          {
            urlPattern: ({ url, request }) =>
              request.method === 'GET' && /^([a-z]\.)?tile\.openstreetmap\.org$/.test(url.hostname),
            handler: 'CacheFirst',
            method: 'GET',
            options: {
              cacheName: 'renta-map-tiles',
              cacheableResponse: { statuses: [0, 200] },
              expiration: { maxEntries: 500, maxAgeSeconds: 30 * DAY, purgeOnQuotaError: true },
            },
          },
        ],
      },
      devOptions: {
        enabled: false,
      },
    }),
  ],
  server: {
    proxy: {
      '/api': {
        target: 'http://127.0.0.1:5000',
        configure(proxy) {
          proxy.on('proxyReq', (proxyReq, req) => {
            const host = req.headers.host
            if (typeof host === 'string') {
              proxyReq.setHeader('host', host)
              proxyReq.setHeader('X-Forwarded-Host', host)
            }
            proxyReq.setHeader('X-Forwarded-Proto', 'https')
          })
        },
      },
    },
  },
})
