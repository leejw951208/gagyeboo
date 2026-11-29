// Pretendard 가변 글꼴(OFL). 글자 범위별로 잘게 나뉜 파일 중 화면에 쓰인 글자의 조각만 내려받는다
import 'pretendard/dist/web/variable/pretendardvariable-dynamic-subset.css'
import './styles.css'

import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import App from './App'

const queryClient = new QueryClient({
  defaultOptions: {
    // 지금은 브라우저 저장소라 실패해도 다시 시도할 일이 없다
    queries: { retry: false },
  },
})

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <QueryClientProvider client={queryClient}>
      <App />
    </QueryClientProvider>
  </StrictMode>,
)
