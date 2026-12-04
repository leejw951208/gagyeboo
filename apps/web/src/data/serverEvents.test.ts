import { describe, expect, it, vi } from 'vitest'
import { watchServerEvents, type ChangeSource, type PageLike } from './serverEvents'

// 변경 알림(SSE): changed를 받거나, 끊겼다 다시 붙거나, 다시 보일 때(연결을 새로 열면서) 장부를 다시 불러오게 한다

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
  const connected = vi.fn()
  const page = new FakePage()
  const stop = watchServerEvents(open, changed, page, connected)
  return { sources, changed, connected, page, stop }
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

  it('다시 보일 때마다 연결이 살아 보여도(얼어 있을 수 있다) 닫고 새로 열어 다시 불러온다', () => {
    const { sources, changed, page } = setup()
    const live = () => sources.filter((s) => !s.closed)
    sources[0].open()
    page.show('hidden')
    expect(sources).toHaveLength(1)
    page.show('visible')
    expect(sources).toHaveLength(2)
    expect(sources[0].closed).toBe(true)
    expect(live()).toEqual([sources[1]])
    expect(changed).toHaveBeenCalledTimes(1)
    // 다시 붙는 중(CONNECTING)이어도 새로 연다
    sources[1].fail(0)
    page.show('visible')
    expect(sources).toHaveLength(3)
    expect(live()).toEqual([sources[2]])
    expect(changed).toHaveBeenCalledTimes(2)
  })

  it('숨겨질 때는 연결을 그대로 둔다', () => {
    const { sources, changed, page } = setup()
    sources[0].open()
    page.show('hidden')
    expect(sources).toHaveLength(1)
    expect(sources[0].closed).toBe(false)
    expect(changed).not.toHaveBeenCalled()
  })

  it('연결이 열릴 때마다(처음, 브라우저가 다시 붙일 때, 다시 보여 새로 열 때) 붙었다고 알린다(보낼 줄을 보낸다)', () => {
    const { sources, connected, page } = setup()
    expect(connected).not.toHaveBeenCalled()
    sources[0].open()
    expect(connected).toHaveBeenCalledTimes(1)
    sources[0].fail(0)
    expect(connected).toHaveBeenCalledTimes(1)
    sources[0].open()
    expect(connected).toHaveBeenCalledTimes(2)
    page.show('visible')
    sources[1].open()
    expect(connected).toHaveBeenCalledTimes(3)
    // changed는 붙었다는 알림이 아니다
    sources[1].send('{"type":"changed"}')
    expect(connected).toHaveBeenCalledTimes(3)
  })

  it('붙었다는 알림을 받지 않아도 된다', () => {
    const changed = vi.fn()
    const source = new FakeSource()
    watchServerEvents(() => source, changed, new FakePage())
    expect(() => source.open()).not.toThrow()
  })

  it('그만두면 연결을 닫고 보이기 감시도 뗀다', () => {
    const { sources, page, stop } = setup()
    stop()
    expect(sources[0].closed).toBe(true)
    expect(page.listeners.size).toBe(0)
  })

  it('새로 연 뒤에 그만두면 지금 연결을 닫는다', () => {
    const { sources, page, stop } = setup()
    page.show('visible')
    expect(sources).toHaveLength(2)
    stop()
    expect(sources.every((s) => s.closed)).toBe(true)
    expect(page.listeners.size).toBe(0)
  })
})
