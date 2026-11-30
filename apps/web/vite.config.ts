/// <reference types="vitest/config" />
import react from '@vitejs/plugin-react'
import { defaultClientConditions, defaultServerConditions, defineConfig } from 'vite'
import { VitePWA } from 'vite-plugin-pwa'

// 화면 색은 src/styles.css의 --bg와 맞춘다.
const BACKGROUND = '#FFFFFF'

export default defineConfig({
  // 공통 패키지(@gagyeboo/shared)는 빌드하지 않고 src의 TypeScript를 바로 읽는다(package.json exports의 source).
  // 화면은 resolve, Node에서 도는 Vitest는 ssr 쪽 조건을 쓴다
  resolve: {
    conditions: ['source', ...defaultClientConditions],
  },
  ssr: {
    resolve: {
      conditions: ['source', ...defaultServerConditions],
    },
  },
  plugins: [
    react(),
    VitePWA({
      registerType: 'autoUpdate',
      includeAssets: ['favicon.svg', 'apple-touch-icon.png'],
      manifest: {
        name: '가계부',
        short_name: '가계부',
        description: '둘이 함께 쓰는 가계부',
        lang: 'ko',
        start_url: '/',
        display: 'standalone',
        background_color: BACKGROUND,
        theme_color: BACKGROUND,
        icons: [
          { src: 'pwa-192.png', sizes: '192x192', type: 'image/png' },
          { src: 'pwa-512.png', sizes: '512x512', type: 'image/png' },
          { src: 'pwa-maskable-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
        ],
      },
      workbox: {
        // 글꼴은 미리 받지 않고(분할 파일이 많아 설치가 무거워짐), 한 번 쓴 파일만 캐시해 둔다
        runtimeCaching: [
          {
            urlPattern: ({ request }) => request.destination === 'font',
            handler: 'CacheFirst',
            options: { cacheName: 'fonts', expiration: { maxEntries: 150 } },
          },
        ],
      },
    }),
  ],
  server: {
    port: 5173,
  },
  test: {
    include: ['src/**/*.test.ts'],
  },
})
