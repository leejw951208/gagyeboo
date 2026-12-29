import type { TransactionInput } from '@gagyeboo/shared/ledger'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { ApiError, CONNECTION_ERROR, createApiLedger } from './apiLedger'
import {
  OUTBOX_KEY,
  createOutboxFlusher,
  markRejected,
  putInOutbox,
  readOutbox,
  removeFromOutbox,
  watchOutbox,
  type OutboxItem,
  type OutboxStorage,
} from './outbox'
import type { PageLike } from './serverEvents'

// 오프라인 입력의 보낼 줄: 연결이 안 될 때 적은 새 내역을 기기(localStorage)에 두었다가 연결되면 앞에서부터 하나씩 보낸다

class MemoryStorage implements OutboxStorage {
  data = new Map<string, string>()
  getItem(key: string) {
    return this.data.get(key) ?? null
  }
  setItem(key: string, value: string) {
    this.data.set(key, value)
  }
  removeItem(key: string) {
    this.data.delete(key)
  }
}

/** 읽기·쓰기가 모두 막힌 저장소(사생활 보호 모드 등) */
class BrokenStorage implements OutboxStorage {
  getItem(): string | null {
    throw new Error('SecurityError')
  }
  setItem() {
    throw new Error('QuotaExceededError')
  }
  removeItem() {
    throw new Error('SecurityError')
  }
}

const lunch: TransactionInput = {
  type: 'expense',
  amount: 12000,
  date: '2026-12-04',
  categoryId: 'c-1',
  paymentMethod: '신한카드',
  memo: null,
}

const ID_A = '0b5e7a52-3c1d-4f6e-9a8b-7c6d5e4f3a21'
const ID_B = '1c6f8b63-4d2e-4a7f-8b9c-8d7e6f5a4b32'
const ID_C = '2d7a9c74-5e3f-4b80-9cad-9e8f7a6b5c43'

const at = (iso: string) => () => new Date(iso)

/** 줄에 a·b·c를 차례로 넣은 저장소 */
function queued(...ids: string[]) {
  const storage = new MemoryStorage()
  ids.forEach((id, i) => putInOutbox(storage, id, { ...lunch, amount: 1000 * (i + 1) }, at(`2026-12-04T0${i}:00:00.000Z`)))
  return storage
}

describe('보낼 줄 넣고 빼기', () => {
  it('비어 있으면 빈 줄이고, 넣은 순서대로 id·입력·넣은 시각을 둔다', () => {
    const storage = new MemoryStorage()
    expect(readOutbox(storage)).toEqual([])
    expect(putInOutbox(storage, ID_A, lunch, at('2026-12-04T01:00:00.000Z'))).toBe(true)
    expect(putInOutbox(storage, ID_B, { ...lunch, amount: 5000 }, at('2026-12-04T02:00:00.000Z'))).toBe(true)
    expect(readOutbox(storage)).toEqual<OutboxItem[]>([
      { id: ID_A, input: lunch, queuedAt: '2026-12-04T01:00:00.000Z', error: null },
      { id: ID_B, input: { ...lunch, amount: 5000 }, queuedAt: '2026-12-04T02:00:00.000Z', error: null },
    ])
    expect(JSON.parse(storage.getItem(OUTBOX_KEY)!)).toHaveLength(2)
  })

  it('내역의 몫을 그대로 담는다. 몫이 글자가 아닌 칸은 버린다(몫이 없는 예전 칸은 그대로)', () => {
    const storage = new MemoryStorage()
    putInOutbox(storage, ID_A, { ...lunch, owner: 'iseo' }, at('2026-12-04T01:00:00.000Z'))
    putInOutbox(storage, ID_B, lunch, at('2026-12-04T02:00:00.000Z'))
    expect(readOutbox(storage).map((item) => item.input.owner)).toEqual(['iseo', undefined])
    const raw = JSON.parse(storage.getItem(OUTBOX_KEY)!) as OutboxItem[]
    raw[0].input = { ...raw[0].input, owner: 1 as unknown as string }
    storage.setItem(OUTBOX_KEY, JSON.stringify(raw))
    expect(readOutbox(storage).map((item) => item.id)).toEqual([ID_B])
  })

  it('같은 id로 다시 넣으면(고쳐서 다시 보내기) 그 자리에서 내용을 바꾸고 거절 문구를 지운다. 넣은 시각은 그대로', () => {
    const storage = queued(ID_A, ID_B)
    markRejected(storage, ID_A, '카테고리를 고르세요.')
    expect(readOutbox(storage)[0].error).toBe('카테고리를 고르세요.')
    putInOutbox(storage, ID_A, { ...lunch, categoryId: 'c-2' }, at('2026-12-05T00:00:00.000Z'))
    expect(readOutbox(storage)).toMatchObject([
      { id: ID_A, input: { categoryId: 'c-2' }, queuedAt: '2026-12-04T00:00:00.000Z', error: null },
      { id: ID_B },
    ])
  })

  it('빼면 그것만 빠지고, 다 빠지면 저장소 키도 지운다', () => {
    const storage = queued(ID_A, ID_B)
    expect(removeFromOutbox(storage, ID_A)).toBe(true)
    expect(readOutbox(storage).map((i) => i.id)).toEqual([ID_B])
    removeFromOutbox(storage, ID_B)
    expect(storage.getItem(OUTBOX_KEY)).toBeNull()
  })

  it('거절 문구는 줄에 있는 것에만 붙인다(그 사이 지웠으면 다시 생기지 않는다)', () => {
    const storage = queued(ID_A)
    markRejected(storage, ID_B, '카테고리를 고르세요.')
    expect(readOutbox(storage)).toMatchObject([{ id: ID_A, error: null }])
  })

  it('깨진 값·모양이 다른 칸은 버리고 읽는다', () => {
    const storage = new MemoryStorage()
    storage.setItem(OUTBOX_KEY, '{oops')
    expect(readOutbox(storage)).toEqual([])
    storage.setItem(OUTBOX_KEY, JSON.stringify({ id: ID_A }))
    expect(readOutbox(storage)).toEqual([])
    const good = { id: ID_A, input: lunch, queuedAt: '2026-12-04T01:00:00.000Z', error: null }
    storage.setItem(
      OUTBOX_KEY,
      JSON.stringify([good, { id: ID_B }, null, { ...good, id: ID_C, input: { ...lunch, amount: '1' } }]),
    )
    expect(readOutbox(storage)).toEqual([good])
  })

  it('저장소를 못 쓰면 오류 없이 빈 줄이고, 넣기·빼기는 false', () => {
    expect(readOutbox(null)).toEqual([])
    expect(putInOutbox(null, ID_A, lunch)).toBe(false)
    const broken = new BrokenStorage()
    expect(readOutbox(broken)).toEqual([])
    expect(putInOutbox(broken, ID_A, lunch)).toBe(false)
    expect(removeFromOutbox(broken, ID_A)).toBe(false)
    expect(() => markRejected(broken, ID_A, 'x')).not.toThrow()
  })
})

/** 보내기 흉내: id별로 정한 결과를 낸다. 보낸 순서를 적어 둔다 */
function sender(outcome: (item: OutboxItem) => 'ok' | Error = () => 'ok') {
  const sent: string[] = []
  const send = vi.fn(async (item: OutboxItem) => {
    sent.push(item.id)
    const result = outcome(item)
    if (result instanceof Error) throw result
    return { id: item.id }
  })
  return { send, sent }
}

const offline = () => new ApiError(CONNECTION_ERROR, null)
const rejected = (message: string, status = 400) => new ApiError(message, status)

describe('보내기', () => {
  it('앞에서부터 하나씩 보내고, 성공한 것은 줄에서 뺀다', async () => {
    const storage = queued(ID_A, ID_B, ID_C)
    const { send, sent } = sender()
    const flush = createOutboxFlusher({ storage, send })
    expect(await flush()).toEqual({ sent: 3, rejected: 0, stopped: false })
    expect(sent).toEqual([ID_A, ID_B, ID_C])
    expect(readOutbox(storage)).toEqual([])
  })

  it('하나가 끝나야 다음을 보낸다(동시에 보내지 않는다)', async () => {
    const storage = queued(ID_A, ID_B)
    let inFlight = 0
    let most = 0
    const send = async () => {
      most = Math.max(most, ++inFlight)
      await new Promise((r) => setTimeout(r, 1))
      inFlight--
    }
    await createOutboxFlusher({ storage, send })()
    expect(most).toBe(1)
  })

  it('연결 오류면 그 자리에서 멈추고 남은 것은 그대로 둔다(다음 때 다시)', async () => {
    const storage = queued(ID_A, ID_B, ID_C)
    const { send, sent } = sender((item) => (item.id === ID_B ? offline() : 'ok'))
    expect(await createOutboxFlusher({ storage, send })()).toEqual({ sent: 1, rejected: 0, stopped: true })
    expect(sent).toEqual([ID_A, ID_B])
    expect(readOutbox(storage).map((i) => [i.id, i.error])).toEqual([
      [ID_B, null],
      [ID_C, null],
    ])
  })

  it('서버가 거절하면(4xx) 그 내역에 문구를 붙여 남기고 다음 것으로 넘어간다', async () => {
    const storage = queued(ID_A, ID_B, ID_C)
    const { send, sent } = sender((item) => (item.id === ID_A ? rejected('카테고리를 고르세요.') : 'ok'))
    expect(await createOutboxFlusher({ storage, send })()).toEqual({ sent: 2, rejected: 1, stopped: false })
    expect(sent).toEqual([ID_A, ID_B, ID_C])
    expect(readOutbox(storage)).toMatchObject([{ id: ID_A, error: '카테고리를 고르세요.' }])
  })

  it('거절된 것도 다음 보내기 때 다시 보낸다(그 사이 고칠 수 있는 서버 사정일 수 있다). 한 번 보내기 안에서는 한 번만', async () => {
    const storage = queued(ID_A)
    const { send } = sender(() => rejected('카테고리를 고르세요.'))
    const flush = createOutboxFlusher({ storage, send })
    await flush()
    expect(send).toHaveBeenCalledTimes(1)
    await flush()
    expect(send).toHaveBeenCalledTimes(2)
    expect(readOutbox(storage)).toMatchObject([{ id: ID_A, error: '카테고리를 고르세요.' }])
  })

  it('알 수 없는 오류(ApiError가 아님)는 연결 오류처럼 멈춘다(내역을 잃지 않게)', async () => {
    const storage = queued(ID_A, ID_B)
    const { send, sent } = sender(() => new TypeError('boom'))
    expect(await createOutboxFlusher({ storage, send })()).toMatchObject({ stopped: true, rejected: 0 })
    expect(sent).toEqual([ID_A])
    expect(readOutbox(storage)).toHaveLength(2)
  })

  it('한 번에 한 흐름만 돈다: 도는 중에 다시 부르면 같은 흐름을 기다린다', async () => {
    const storage = queued(ID_A, ID_B)
    let release!: () => void
    const gate = new Promise<void>((r) => (release = r))
    const send = vi.fn(async () => {
      await gate
    })
    const flush = createOutboxFlusher({ storage, send })
    const first = flush()
    const second = flush()
    expect(second).toBe(first)
    release()
    expect(await first).toEqual({ sent: 2, rejected: 0, stopped: false })
    expect(send).toHaveBeenCalledTimes(2)
    // 끝나면 새로 부를 수 있다
    putInOutbox(storage, ID_C, lunch)
    expect(await flush()).toEqual({ sent: 1, rejected: 0, stopped: false })
  })

  it('보내는 동안 줄에 들어온 것·고쳐서 다시 넣은 것도 같은 흐름에서 보낸다. 그 사이 지운 것은 보내지 않는다', async () => {
    const storage = queued(ID_A, ID_B)
    putInOutbox(storage, ID_C, lunch)
    markRejected(storage, ID_C, '카테고리를 고르세요.')
    const bodies: [string, number][] = []
    const send = vi.fn(async (item: OutboxItem) => {
      bodies.push([item.id, item.input.amount])
      if (item.id === ID_A) {
        // 보내는 중에 새 내역이 들어오고, 거절됐던 c를 고치고, b를 지운다
        putInOutbox(storage, '3e8b0d85-6f40-4c91-8dbe-af90ab7c6d54', lunch)
        putInOutbox(storage, ID_C, { ...lunch, amount: 777 })
        removeFromOutbox(storage, ID_B)
      }
    })
    const result = await createOutboxFlusher({ storage, send })()
    expect(bodies).toEqual([
      [ID_A, 1000],
      [ID_C, 777],
      ['3e8b0d85-6f40-4c91-8dbe-af90ab7c6d54', 12000],
    ])
    expect(result).toEqual({ sent: 3, rejected: 0, stopped: false })
    expect(readOutbox(storage)).toEqual([])
  })

  it('이번 흐름에서 거절된 것을 그 사이 고쳐 다시 넣으면 같은 흐름에서 고친 내용으로 다시 보낸다', async () => {
    const storage = queued(ID_A, ID_B)
    const bodies: [string, number][] = []
    const send = vi.fn(async (item: OutboxItem) => {
      bodies.push([item.id, item.input.amount])
      if (item.id === ID_A && item.input.amount === 1000) throw rejected('카테고리를 고르세요.')
      if (item.id === ID_B) putInOutbox(storage, ID_A, { ...lunch, amount: 4000 })
    })
    expect(await createOutboxFlusher({ storage, send })()).toEqual({ sent: 2, rejected: 1, stopped: false })
    expect(bodies).toEqual([
      [ID_A, 1000],
      [ID_B, 2000],
      [ID_A, 4000],
    ])
    expect(readOutbox(storage)).toEqual([])
  })

  it('끝나면 결과를 알린다(성공이 있으면 화면이 장부를 다시 불러온다)', async () => {
    const storage = queued(ID_A)
    const onDone = vi.fn()
    await createOutboxFlusher({ storage, send: sender().send, onDone })()
    expect(onDone).toHaveBeenCalledWith({ sent: 1, rejected: 0, stopped: false })
  })

  it('서버 API 클라이언트로 보내면 같은 id를 본문에 담고, 거절 문구는 서버 문구 그대로다', async () => {
    const storage = queued(ID_A, ID_B)
    const bodies: unknown[] = []
    const fetch = vi.fn(async (_url: string, init?: RequestInit) => {
      const body = JSON.parse(init!.body as string) as { id: string }
      bodies.push(body)
      return body.id === ID_A
        ? new Response(JSON.stringify({ message: '카테고리를 고르세요.' }), { status: 400 })
        : new Response(JSON.stringify(body), { status: 201 })
    })
    const ledger = createApiLedger(fetch)
    const result = await createOutboxFlusher({
      storage,
      send: (item) => ledger.createTransaction(item.input, item.id),
    })()
    expect(result).toEqual({ sent: 1, rejected: 1, stopped: false })
    expect(bodies).toEqual([
      { ...lunch, amount: 1000, id: ID_A },
      { ...lunch, amount: 2000, id: ID_B },
    ])
    expect(readOutbox(storage)).toMatchObject([{ id: ID_A, error: '카테고리를 고르세요.' }])
  })

  it('서버에 닿지 못하면(fetch 실패) 아무것도 빼지 않고 멈춘다', async () => {
    const storage = queued(ID_A, ID_B)
    const fetch = vi.fn(async () => {
      throw new TypeError('Failed to fetch')
    })
    const ledger = createApiLedger(fetch)
    const result = await createOutboxFlusher({
      storage,
      send: (item) => ledger.createTransaction(item.input, item.id),
    })()
    expect(result).toEqual({ sent: 0, rejected: 0, stopped: true })
    expect(fetch).toHaveBeenCalledTimes(1)
    expect(readOutbox(storage)).toHaveLength(2)
  })
})

class FakeWindow {
  listeners = new Map<string, Set<() => void>>()
  addEventListener(type: 'online' | 'focus', listener: () => void) {
    if (!this.listeners.has(type)) this.listeners.set(type, new Set())
    this.listeners.get(type)!.add(listener)
  }
  removeEventListener(type: 'online' | 'focus', listener: () => void) {
    this.listeners.get(type)?.delete(listener)
  }
  fire(type: 'online' | 'focus') {
    for (const listener of this.listeners.get(type) ?? []) listener()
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

describe('보내기 때', () => {
  afterEach(() => {
    vi.useRealTimers()
  })

  function setup(hasItems = true) {
    vi.useFakeTimers()
    const flush = vi.fn()
    const win = new FakeWindow()
    const page = new FakePage()
    const stop = watchOutbox({ flush, hasItems: () => hasItems, win, page })
    return { flush, win, page, stop }
  }

  it('켜자마자 한 번, online·focus·다시 보일 때마다 보낸다', () => {
    const { flush, win, page } = setup()
    expect(flush).toHaveBeenCalledTimes(1)
    win.fire('online')
    win.fire('focus')
    page.show('hidden')
    expect(flush).toHaveBeenCalledTimes(3)
    page.show('visible')
    expect(flush).toHaveBeenCalledTimes(4)
  })

  it('줄이 비지 않은 동안 30초마다 보낸다', () => {
    const { flush } = setup(true)
    flush.mockClear()
    vi.advanceTimersByTime(29_999)
    expect(flush).not.toHaveBeenCalled()
    vi.advanceTimersByTime(1)
    expect(flush).toHaveBeenCalledTimes(1)
    vi.advanceTimersByTime(30_000)
    expect(flush).toHaveBeenCalledTimes(2)
  })

  it('줄이 비었으면 30초 타이머는 보내지 않는다', () => {
    const { flush } = setup(false)
    flush.mockClear()
    vi.advanceTimersByTime(90_000)
    expect(flush).not.toHaveBeenCalled()
  })

  it('그만 들으면 이벤트·타이머를 모두 푼다', () => {
    const { flush, win, page, stop } = setup()
    stop()
    flush.mockClear()
    win.fire('online')
    win.fire('focus')
    page.show('visible')
    vi.advanceTimersByTime(60_000)
    expect(flush).not.toHaveBeenCalled()
  })
})
