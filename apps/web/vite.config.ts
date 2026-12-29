/// <reference types="vitest/config" />
import react from '@vitejs/plugin-react'
import { defaultClientConditions, defaultServerConditions, defineConfig } from 'vite'
import { VitePWA } from 'vite-plugin-pwa'

// 종이색은 src/styles.css의 --bg, 표지색은 --accent와 맞춘다.
const BACKGROUND = '#FDFEFB'
const COVER = '#1D5743'

// 개발·미리보기 서버가 /api를 넘길 곳. 기본은 개발 API(pnpm dev:api, 3000, 개발 DB)다.
// 옛 기록을 실사용 서버로 옮길 때만 API_TARGET=http://localhost:8080으로 띄운다(docs/development.md '옛 기록 옮기기').
// 같은 주소라 CORS가 필요 없고 폰(--host)에서도 된다. 변경 알림(SSE)도 모아 두지 않고 그대로 흘려보낸다
// (Vite 프록시는 응답을 압축·버퍼링하지 않는다)
const apiProxy = {
  '/api': { target: process.env.API_TARGET || 'http://localhost:3000', changeOrigin: false },
}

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
        description: '함께 쓰는 가계부',
        lang: 'ko',
        start_url: '/',
        display: 'standalone',
        background_color: BACKGROUND,
        theme_color: COVER,
        icons: [
          { src: 'pwa-192.png', sizes: '192x192', type: 'image/png' },
          { src: 'pwa-512.png', sizes: '512x512', type: 'image/png' },
          { src: 'pwa-maskable-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
        ],
      },
      workbox: {
        // 서버 API(/api)는 서비스 워커가 손대지 않는다. 주소로 열어도 앱 화면(index.html)으로 바꾸지 않고,
        // 아래 캐시 규칙도 글꼴만 잡으므로 장부 응답과 변경 알림(SSE)은 늘 서버로 간다
        navigateFallbackDenylist: [/^\/api(\/|$)/],
        // 글꼴은 미리 받지 않고(분할 파일이 많아 설치가 무거워짐), 한 번 쓴 파일만 캐시해 둔다
        runtimeCaching: [
          {
            urlPattern: ({ request }) => request.destination === 'font',
            handler: 'CacheFirst',
            options: { cacheName: 'fonts', expiration: { maxEntries: 500 } },
          },
        ],
      },
    }),
  ],
  server: {
    port: 5173,
    proxy: apiProxy,
  },
  preview: {
    proxy: apiProxy,
  },
  test: {
    include: ['src/**/*.test.ts'],
  },
})
