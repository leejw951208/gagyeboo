// 서버의 변경 알림(SSE, GET /api/events). 알림에는 무엇이 바뀌었는지 없고 {"type":"changed"}만 온다.
// 받으면 화면이 장부를 다시 불러온다(queries.ts의 useServerEvents).

export const EVENTS_URL = '/api/events'

/** 쓰는 것만 뽑은 EventSource 모양(테스트에서 흉내 낸다) */
export interface ChangeSource {
  onopen: ((event: Event) => void) | null
  onerror: ((event: Event) => void) | null
  onmessage: ((event: MessageEvent) => void) | null
  close(): void
}

/** 쓰는 것만 뽑은 document 모양 */
export interface PageLike {
  readonly visibilityState: DocumentVisibilityState
  addEventListener(type: 'visibilitychange', listener: () => void): void
  removeEventListener(type: 'visibilitychange', listener: () => void): void
}

function isChanged(data: unknown): boolean {
  if (typeof data !== 'string') return false
  try {
    return (JSON.parse(data) as { type?: unknown } | null)?.type === 'changed'
  } catch {
    return false
  }
}

/**
 * 변경 알림을 듣는다. onChanged는 장부를 다시 불러올 때마다 부른다:
 * - changed를 받았을 때
 * - 끊겼던 연결을 브라우저가 다시 붙였을 때(그동안 놓친 변경이 있을 수 있다)
 * - 앱이 다시 보일 때마다 연결을 닫고 새로 열면서. 아이폰 PWA는 백그라운드로 가면 연결이 끊기는데,
 *   돌아와도 readyState가 OPEN이나 CONNECTING으로 남은 채 아무것도 오지 않을 수 있어 상태를 믿지 않는다
 * onConnected는 연결이 열릴 때마다(처음, 다시 붙을 때, 새로 열 때) 부른다. 서버에 닿았다는 뜻이라 보낼 줄을 보낸다.
 * 연결은 늘 하나만 연다. 돌려준 함수를 부르면 지금 연결을 닫고 그만 듣는다.
 */
export function watchServerEvents(
  open: () => ChangeSource,
  onChanged: () => void,
  page: PageLike,
  onConnected?: () => void,
): () => void {
  const connect = () => {
    const source = open()
    let lost = false
    source.onerror = () => {
      lost = true
    }
    source.onopen = () => {
      if (lost) onChanged()
      lost = false
      onConnected?.()
    }
    source.onmessage = (event) => {
      if (isChanged(event.data)) onChanged()
    }
    return source
  }

  let source = connect()
  const onVisibility = () => {
    if (page.visibilityState !== 'visible') return
    source.close()
    source = connect()
    onChanged()
  }
  page.addEventListener('visibilitychange', onVisibility)
  return () => {
    page.removeEventListener('visibilitychange', onVisibility)
    source.close()
  }
}
