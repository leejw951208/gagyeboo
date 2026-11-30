import 'pretendard/dist/web/variable/pretendardvariable-dynamic-subset.css'
import './styles.css'

import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import App from './App'

const queryClient = new QueryClient({
  defaultOptions: {
    // 집 와이파이가 잠깐 끊긴 정도는 한 번 더 해 본다. 서버가 꺼져 있으면 곧 연결 안내를 보인다
    queries: { retry: 1 },
  },
})

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <QueryClientProvider client={queryClient}>
      <App />
    </QueryClientProvider>
  </StrictMode>,
)
