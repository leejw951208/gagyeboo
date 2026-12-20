import { isOwner, type TransactionInput } from '@gagyeboo/shared/ledger'
import { ApiError, isConnectionError } from './apiLedger'
import type { StorageLike } from './localLedger'
import type { PageLike } from './serverEvents'

// 오프라인 입력의 보낼 줄(outbox). 서버(집 맥)에 닿지 못해 새 내역(일반 지출·수입) 저장이 실패하면,
// 그 내역을 화면이 정한 id와 함께 기기 저장소(localStorage)에 두었다가 연결되면 앞에서부터 하나씩 보낸다.
// 서버는 같은 id를 두 번 받아도 하나만 만든다(장부 코어 createTransaction).
// 기기마다 자기 줄을 보낸다. iOS 홈 화면 앱과 Safari는 저장소가 따로라 줄도 따로다.
// 저장소 접근은 모두 try/catch로 감싸, 저장소를 못 쓰면 줄이 없는 것처럼 동작한다

/** 보낼 줄을 두는 키 */
export const OUTBOX_KEY = 'gagyeboo:outbox'

/** 줄이 비지 않은 동안 다시 보내 보는 간격(ms) */
export const OUTBOX_RETRY_MS = 30_000

export interface OutboxStorage extends StorageLike {
  removeItem(key: string): void
}

export interface OutboxItem {
  /** 화면이 정한 내역 id(uuid). 서버에 같은 id로 보내 다시 보내도 하나만 생긴다 */
  id: string
  input: TransactionInput
  /** 줄에 처음 넣은 시각(ISO). 같은 날 내역 사이의 순서에 쓴다 */
  queuedAt: string
  /** 서버가 거절한 문구(4xx). 없으면 null */
  error: string | null
}

const isText = (v: unknown): v is string => typeof v === 'string'
const isTextOrNull = (v: unknown) => v === null || isText(v)

function isInput(value: unknown): value is TransactionInput {
  const v = value as Record<string, unknown> | null
  return (
    typeof v === 'object' &&
    v !== null &&
    (v.type === 'income' || v.type === 'expense') &&
    Number.isInteger(v.amount) &&
    isText(v.date) &&
    isText(v.categoryId) &&
    isTextOrNull(v.paymentMethod) &&
    isTextOrNull(v.memo) &&
    (v.merchant === undefined || isTextOrNull(v.merchant)) &&
    // 몫 칸이 생기기 전에 넣은 내역은 몫이 없다(서버가 공용으로 만든다)
    (v.owner === undefined || isOwner(v.owner)) &&
    // 합계 제외 칸이 생기기 전에 넣은 내역은 값이 없다(서버가 합계에 넣는 것으로 만든다)
    (v.excludeFromTotal === undefined || typeof v.excludeFromTotal === 'boolean')
  )
}

function isItem(value: unknown): value is OutboxItem {
  const v = value as Record<string, unknown> | null
  return (
    typeof v === 'object' &&
    v !== null &&
    isText(v.id) &&
    isText(v.queuedAt) &&
    isTextOrNull(v.error) &&
    isInput(v.input)
  )
}

/** 줄에 있는 내역(넣은 순서). 비었거나 저장소를 못 쓰거나 깨졌으면 빈 줄, 모양이 다른 칸은 버린다 */
export function readOutbox(storage: StorageLike | null): OutboxItem[] {
  if (!storage) return []
  try {
    const raw = storage.getItem(OUTBOX_KEY)
    if (raw === null) return []
    const parsed: unknown = JSON.parse(raw)
    return Array.isArray(parsed) ? parsed.filter(isItem) : []
  } catch {
    return []
  }
}

/** 줄 전체를 적는다. 다 비면 키를 지운다. 적지 못하면(막힘·가득 참) false */
function writeOutbox(storage: OutboxStorage, items: readonly OutboxItem[]): boolean {
  try {
    if (items.length === 0) storage.removeItem(OUTBOX_KEY)
    else storage.setItem(OUTBOX_KEY, JSON.stringify(items))
    return true
  } catch {
    return false
  }
}

/**
 * 줄에 넣는다. 같은 id가 이미 있으면(고쳐서 다시 보내기) 그 자리에서 내용을 바꾸고 거절 문구를 지운다(넣은 시각은 그대로).
 * 넣지 못하면(저장소가 없거나 막힘) false: 부르는 쪽은 원래 오류 문구를 보인다
 */
export function putInOutbox(
  storage: OutboxStorage | null,
  id: string,
  input: TransactionInput,
  now: () => Date = () => new Date(),
): boolean {
  if (!storage) return false
  const items = readOutbox(storage)
  const index = items.findIndex((item) => item.id === id)
  if (index >= 0) items[index] = { ...items[index], input, error: null }
  else items.push({ id, input, queuedAt: now().toISOString(), error: null })
  return writeOutbox(storage, items)
}

/** 줄에서 뺀다(보냈거나 '지우기'). 적지 못하면 false */
export function removeFromOutbox(storage: OutboxStorage | null, id: string): boolean {
  if (!storage) return false
  return writeOutbox(
    storage,
    readOutbox(storage).filter((item) => item.id !== id),
  )
}

/** 서버가 거절한 문구를 붙인다. 그 사이 줄에서 빠졌으면 아무것도 하지 않는다. 적지 못해도 오류를 내지 않는다 */
export function markRejected(storage: OutboxStorage | null, id: string, message: string): void {
  if (!storage) return
  const items = readOutbox(storage)
  const index = items.findIndex((item) => item.id === id)
  if (index < 0) return
  items[index] = { ...items[index], error: message }
  writeOutbox(storage, items)
}

export interface FlushResult {
  /** 보내서 서버에 들어간 수(줄에서 뺐다) */
  sent: number
  /** 서버가 거절해 문구를 붙여 남긴 수 */
  rejected: number
  /** 연결 오류로 멈췄는지(남은 것은 다음 때 다시) */
  stopped: boolean
}

interface FlusherOptions {
  storage: OutboxStorage
  /** 내역 하나를 서버로 보낸다(같은 id로). 실패하면 ApiError를 던진다 */
  send: (item: OutboxItem) => Promise<unknown>
  /** 한 흐름이 끝날 때마다. 보낸 것이 있으면 화면이 장부 쿼리를 다시 불러온다 */
  onDone?: (result: FlushResult) => void
}

/**
 * 줄을 보내는 함수를 만든다. 한 번에 한 흐름만 돌고, 도는 중에 다시 부르면 그 흐름을 같이 기다린다.
 * 흐름마다 줄을 앞에서부터 하나씩 보낸다(하나가 끝나야 다음). 보낼 때마다 줄을 새로 읽어,
 * 그 사이 들어온 것·고쳐 다시 넣은 것은 같은 흐름에서 보내고 지운 것은 보내지 않는다.
 * - 성공: 줄에서 뺀다
 * - 연결 오류(서버에 닿지 못함): 멈춘다. 남은 것은 다음 때 다시
 * - 서버가 거절(연결 오류가 아닌 ApiError): 그 내역에 서버 문구를 붙여 남기고 다음 것으로. 다음 흐름에서 다시 보낸다
 * - ApiError가 아닌 오류: 내역을 잃지 않게 연결 오류처럼 멈춘다
 * 한 흐름 안에서 같은 내용을 두 번 보내지는 않는다(거절된 것은 고쳐 다시 넣었을 때만 다시 보낸다)
 */
export function createOutboxFlusher({ storage, send, onDone }: FlusherOptions) {
  let running: Promise<FlushResult> | null = null

  async function run(): Promise<FlushResult> {
    const result: FlushResult = { sent: 0, rejected: 0, stopped: false }
    // 이번 흐름에서 보낸 내용(id → 입력 JSON)
    const tried = new Map<string, string>()
    for (;;) {
      const next = readOutbox(storage).find((item) => tried.get(item.id) !== JSON.stringify(item.input))
      if (!next) break
      tried.set(next.id, JSON.stringify(next.input))
      try {
        await send(next)
      } catch (error) {
        if (!(error instanceof ApiError) || isConnectionError(error)) {
          result.stopped = true
          break
        }
        markRejected(storage, next.id, error.message)
        result.rejected += 1
        continue
      }
      removeFromOutbox(storage, next.id)
      result.sent += 1
    }
    onDone?.(result)
    return result
  }

  return function flush(): Promise<FlushResult> {
    running ??= run().finally(() => {
      running = null
    })
    return running
  }
}

/** 쓰는 것만 뽑은 window 모양 */
export interface WindowLike {
  addEventListener(type: 'online' | 'focus', listener: () => void): void
  removeEventListener(type: 'online' | 'focus', listener: () => void): void
}

interface TriggerOptions {
  flush: () => void
  /** 줄에 남은 것이 있는지(30초마다 볼 때) */
  hasItems: () => boolean
  win: WindowLike
  page: PageLike
}

/**
 * 보낼 때를 듣는다: 켜자마자 한 번, online 이벤트, 화면이 다시 보일 때(focus·visibilitychange),
 * 줄이 비지 않은 동안 30초마다. 변경 알림(SSE)이 다시 연결될 때는 useServerEvents가 따로 부른다.
 * 돌려준 함수를 부르면 모두 푼다
 */
export function watchOutbox({ flush, hasItems, win, page }: TriggerOptions): () => void {
  const now = () => flush()
  const onVisibility = () => {
    if (page.visibilityState === 'visible') flush()
  }
  win.addEventListener('online', now)
  win.addEventListener('focus', now)
  page.addEventListener('visibilitychange', onVisibility)
  const timer = setInterval(() => {
    if (hasItems()) flush()
  }, OUTBOX_RETRY_MS)
  flush()
  return () => {
    win.removeEventListener('online', now)
    win.removeEventListener('focus', now)
    page.removeEventListener('visibilitychange', onVisibility)
    clearInterval(timer)
  }
}
