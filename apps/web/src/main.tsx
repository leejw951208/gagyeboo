import '@fontsource/gowun-batang/400.css'
import '@fontsource/gowun-batang/700.css'
import '@fontsource/ibm-plex-sans-kr/400.css'
import '@fontsource/ibm-plex-sans-kr/500.css'
import '@fontsource/ibm-plex-sans-kr/600.css'
import './styles.css'

import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import App from './App'

const queryClient = new QueryClient({
  defaultOptions: {
    // 집 와이파이가 잠깐 끊긴 정도는 한 번 더 해 본다. 서버가 꺼져 있으면 곧 연결 안내를 보인다.
    // 서버는 집 와이파이 안의 맥이라, 브라우저가 온라인인지(navigator.onLine)와 서버에 닿는지가 다르다.
    // 오프라인이어도 멈춰 두지 않고 바로 해 봐서 연결 오류를 받는다:
    // 기기에 둔 분류 목록을 꺼내 쓰고, 새 내역은 보낼 줄에 넣는다(오프라인 입력)
    queries: { retry: 1, networkMode: 'always' },
    mutations: { networkMode: 'always' },
  },
})

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <QueryClientProvider client={queryClient}>
      <App />
    </QueryClientProvider>
  </StrictMode>,
)
