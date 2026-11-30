import { describe, expect, it, vi } from 'vitest'
import { watchServerEvents, type ChangeSource, type PageLike } from './serverEvents'

// 변경 알림(SSE): changed를 받거나, 끊겼다 다시 붙거나, 다시 보일 때 끊겨 있으면 장부를 다시 불러오게 한다

const OPEN = 1
const CLOSED = 2

class FakeSource implements ChangeSource {
  readyState = 0
  closed = false
  onopen: ((event: Event) => void) | null = null
  onerror: ((event: Event) => void) | null = null
  onmessage: ((event: MessageEvent) => void) | null = null
  open() {
    this.readyState = OPEN
    this.onopen?.({} as Event)
  }
  fail(readyState: number) {
    this.readyState = readyState
    this.onerror?.({} as Event)
  }
  send(data: string) {
    this.onmessage?.({ data } as MessageEvent)
  }
  close() {
    this.closed = true
    this.readyState = CLOSED
  }
}

class FakePage implements PageLike {
  visibilityState: DocumentVisibilityState = 'visible'
  listeners = new Set<() => void>()
  addEventListener(_type: 'visibilitychange', listener: () => void) {
    this.listeners.add(listener)
  }
  removeEventListener(_type: 'visibilitychange', listener: () => void) {
    this.listeners.delete(listener)
  }
  show(state: DocumentVisibilityState) {
    this.visibilityState = state
    for (const listener of this.listeners) listener()
  }
}

function setup() {
  const sources: FakeSource[] = []
  const open = () => {
    const source = new FakeSource()
    sources.push(source)
    return source
  }
  const changed = vi.fn()
  const page = new FakePage()
  const stop = watchServerEvents(open, changed, page)
  return { sources, changed, page, stop }
}

describe('변경 알림 받기', () => {
  it('처음 붙을 때는 다시 불러오지 않고, changed를 받으면 다시 불러온다', () => {
    const { sources, changed } = setup()
    sources[0].open()
    expect(changed).not.toHaveBeenCalled()
    sources[0].send('{"type":"changed"}')
    expect(changed).toHaveBeenCalledTimes(1)
  })

  it('모르는 이벤트나 읽을 수 없는 내용은 무시한다', () => {
    const { sources, changed } = setup()
    sources[0].send('{"type":"other"}')
    sources[0].send('not json')
    expect(changed).not.toHaveBeenCalled()
  })

  it('끊겼다가 브라우저가 다시 붙이면 그동안 놓친 변경이 있을 수 있어 다시 불러온다', () => {
    const { sources, changed } = setup()
    sources[0].open()
    sources[0].fail(0)
    sources[0].open()
    expect(changed).toHaveBeenCalledTimes(1)
    expect(sources).toHaveLength(1)
  })

  it('다시 보일 때 연결이 닫혀 있으면 새로 열고 다시 불러온다', () => {
    const { sources, changed, page } = setup()
    sources[0].fail(CLOSED)
    page.show('hidden')
    expect(sources).toHaveLength(1)
    page.show('visible')
    expect(sources).toHaveLength(2)
    expect(changed).toHaveBeenCalledTimes(1)
    // 새 연결의 알림도 받는다
    sources[1].open()
    sources[1].send('{"type":"changed"}')
    expect(changed).toHaveBeenCalledTimes(2)
  })

  it('다시 보일 때 연결이 살아 있거나 다시 붙는 중이면 그대로 둔다', () => {
    const { sources, changed, page } = setup()
    sources[0].open()
    page.show('visible')
    sources[0].fail(0)
    page.show('visible')
    expect(sources).toHaveLength(1)
    expect(changed).not.toHaveBeenCalled()
  })

  it('그만두면 연결을 닫고 보이기 감시도 뗀다', () => {
    const { sources, page, stop } = setup()
    stop()
    expect(sources[0].closed).toBe(true)
    expect(page.listeners.size).toBe(0)
  })
})
