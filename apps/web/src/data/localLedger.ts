import {
  LedgerError,
  createLedger,
  freshLedgerState,
  type Category,
  type Ledger,
  type LedgerOptions,
  type LedgerState,
  type LedgerStore,
  type TransactionType,
} from '@gagyeboo/shared/ledger'

// 서버(apps/api)에 붙기 전까지 쓰는 브라우저 저장소. 장부 규칙은 공통 패키지의 장부 코어(createLedger)가 맡고,
// 여기는 localStorage에 장부 전체를 읽고 쓰는 일만 한다.
// 함수 모양이 API 호출과 같아(Promise 반환) 화면 쪽(TanStack Query)은 그대로 두고 이 파일만 fetch로 바꾸면 된다.

export const STORAGE_KEY = 'gagyeboo:v1'

const QUOTA_ERRORS = new Set(['QuotaExceededError', 'NS_ERROR_DOM_QUOTA_REACHED'])

export interface StorageLike {
  getItem(key: string): string | null
  setItem(key: string, value: string): void
}

/** 기본 분류 id. 예전부터 'expense-1'처럼 저장해 왔으므로 그대로 쓴다 */
export const localCategoryId = (type: TransactionType, index: number) => `${type}-${index + 1}`

function isLedgerState(value: unknown): value is LedgerState {
  const v = value as LedgerState | null
  return (
    typeof v === 'object' &&
    v !== null &&
    v.version === 1 &&
    Array.isArray(v.categories) &&
    Array.isArray(v.transactions) &&
    // 반복 항목 칸 하나가 비정상이라고 장부 전체를 버리지 않는다. normalize가 []로 채운다
    (v.recurringRules == null || Array.isArray(v.recurringRules)) &&
    (v.allocations == null || Array.isArray(v.allocations))
  )
}

/**
 * 예전 데이터를 지금 모양으로 맞춘다. 반복 기능 이전 데이터에는 없는 필드를 채우고,
 * 없앤 숨기기 칸(hidden)은 걷어 낸다. 숨긴 분류는 되살릴 방법이 없으니 모두 보이게 된다.
 * 칸을 지워 두면 옛 앱 버전도 없는 값을 '보임'으로 읽어 다시 숨기지 않는다.
 */
function normalize(state: LedgerState): LedgerState {
  return {
    ...state,
    categories: state.categories.map(
      ({ hidden: _hidden, ...c }: Category & { hidden?: boolean }) => c,
    ),
    recurringRules: state.recurringRules ?? [],
    allocations: state.allocations ?? [],
    transactions: state.transactions.map((t) => ({
      ...t,
      recurringRuleId: t.recurringRuleId ?? null,
      occurrenceDate: t.occurrenceDate ?? null,
    })),
  }
}

/**
 * 장부 작업을 부른 순서대로 하나씩 돌린다. 코어는 store.load()와 store.save() 사이에 await가 있어서,
 * 한 탭에서 동시에 부른 두 작업이 같은 장부를 읽으면 나중 저장이 먼저 저장을 덮어쓴다.
 * 앞 작업이 실패해도 다음 작업은 돈다.
 */
function oneAtATime(ledger: Ledger): Ledger {
  let last: Promise<unknown> = Promise.resolve()
  const queued: Record<string, unknown> = {}
  for (const [name, run] of Object.entries(ledger)) {
    const call = run as (...args: unknown[]) => Promise<unknown>
    queued[name] = (...args: unknown[]) => {
      const result = last.then(() => call(...args))
      last = result.catch(() => undefined)
      return result
    }
  }
  return queued as Ledger
}

export function createLocalLedger(storage: StorageLike, options: LedgerOptions = {}): Ledger {
  const now = options.now ?? (() => new Date())

  function save(state: LedgerState) {
    try {
      storage.setItem(STORAGE_KEY, JSON.stringify(state))
    } catch (err) {
      if (err instanceof DOMException && QUOTA_ERRORS.has(err.name)) {
        throw new LedgerError('저장 공간이 부족해요. 브라우저 저장 공간을 정리한 뒤 다시 시도하세요.')
      }
      throw err
    }
  }

  function load(): LedgerState {
    const raw = storage.getItem(STORAGE_KEY)
    if (raw !== null) {
      try {
        const parsed: unknown = JSON.parse(raw)
        if (isLedgerState(parsed)) return normalize(parsed)
      } catch {
        // 아래에서 원본을 보관한 뒤 새로 시작한다
      }
      // 읽을 수 없는 데이터는 지우지 않고 따로 보관해 둔다
      storage.setItem(`${STORAGE_KEY}:broken:${now().getTime()}`, raw)
    }
    const fresh = freshLedgerState(localCategoryId)
    save(fresh)
    return fresh
  }

  const store: LedgerStore = {
    load: async () => load(),
    save: async (state) => save(state),
  }
  return oneAtATime(createLedger(store, { ...options, now }))
}
