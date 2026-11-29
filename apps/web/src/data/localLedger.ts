import { isValidIsoDate, isInMonth, type YearMonth } from '../lib/date'
import { isValidAmount } from '../lib/money'
import { defaultCategories } from './defaultCategories'
import type {
  Category,
  CategoryPatch,
  NewCategoryInput,
  Transaction,
  TransactionInput,
  TransactionType,
} from './types'

// 서버(apps/api)가 생기기 전까지 쓰는 브라우저 저장소.
// 함수 모양을 나중의 API 호출과 같게(Promise 반환) 맞춰 두어,
// 화면 쪽(TanStack Query)은 그대로 두고 이 파일만 fetch로 바꾸면 되게 한다.

export const STORAGE_KEY = 'gagyeboo:v1'

const MEMO_MAX = 200
const PAYMENT_MAX = 30
export const CATEGORY_NAME_MAX = 20

export interface StorageLike {
  getItem(key: string): string | null
  setItem(key: string, value: string): void
}

interface LedgerState {
  version: 1
  categories: Category[]
  transactions: Transaction[]
}

export interface LedgerOptions {
  now?: () => Date
  newId?: () => string
}

export class LedgerError extends Error {}

/** randomUUID는 https·localhost에서만 되므로 getRandomValues로 UUID v4를 만든다 */
export function uuidV4(): string {
  const b = crypto.getRandomValues(new Uint8Array(16))
  b[6] = (b[6] & 0x0f) | 0x40
  b[8] = (b[8] & 0x3f) | 0x80
  const hex = [...b].map((x) => x.toString(16).padStart(2, '0')).join('')
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`
}

function isLedgerState(value: unknown): value is LedgerState {
  const v = value as LedgerState | null
  return (
    typeof v === 'object' &&
    v !== null &&
    v.version === 1 &&
    Array.isArray(v.categories) &&
    Array.isArray(v.transactions)
  )
}

function cleanText(value: string | null, max: number): string | null {
  const trimmed = value?.trim() ?? ''
  return trimmed === '' ? null : trimmed.slice(0, max)
}

export function createLocalLedger(storage: StorageLike, options: LedgerOptions = {}) {
  const now = options.now ?? (() => new Date())
  const newId = options.newId ?? uuidV4

  function load(): LedgerState {
    const raw = storage.getItem(STORAGE_KEY)
    if (raw !== null) {
      try {
        const parsed: unknown = JSON.parse(raw)
        if (isLedgerState(parsed)) return parsed
      } catch {
        // 아래에서 원본을 보관한 뒤 새로 시작한다
      }
      // 읽을 수 없는 데이터는 지우지 않고 따로 보관해 둔다
      storage.setItem(`${STORAGE_KEY}:broken:${now().getTime()}`, raw)
    }
    const fresh: LedgerState = { version: 1, categories: defaultCategories(), transactions: [] }
    save(fresh)
    return fresh
  }

  function save(state: LedgerState) {
    storage.setItem(STORAGE_KEY, JSON.stringify(state))
  }

  function validate(state: LedgerState, input: TransactionInput): TransactionInput {
    if (input.type !== 'income' && input.type !== 'expense') {
      throw new LedgerError('수입인지 지출인지 고르세요.')
    }
    if (!isValidAmount(input.amount)) throw new LedgerError('금액을 1원 이상 정수로 입력하세요.')
    if (!isValidIsoDate(input.date)) throw new LedgerError('날짜를 확인하세요.')
    const category = state.categories.find((c) => c.id === input.categoryId)
    if (!category || category.type !== input.type) throw new LedgerError('분류를 고르세요.')
    return {
      type: input.type,
      amount: input.amount,
      date: input.date,
      categoryId: input.categoryId,
      paymentMethod: cleanText(input.paymentMethod, PAYMENT_MAX),
      memo: cleanText(input.memo, MEMO_MAX),
    }
  }

  /** 다듬은 분류 이름을 돌려준다. 같은 유형 안에서 이름이 겹치면(자기 자신 제외) 막는다 */
  function validateCategoryName(
    state: LedgerState,
    type: TransactionType,
    name: string,
    selfId?: string,
  ): string {
    const trimmed = name.trim()
    if (trimmed === '') throw new LedgerError('분류 이름을 입력하세요.')
    if ([...trimmed].length > CATEGORY_NAME_MAX) {
      throw new LedgerError(`분류 이름은 ${CATEGORY_NAME_MAX}자까지 쓸 수 있어요.`)
    }
    const key = trimmed.toLowerCase()
    const same = state.categories.find(
      (c) => c.type === type && c.id !== selfId && c.name.trim().toLowerCase() === key,
    )
    if (same?.hidden) {
      throw new LedgerError('숨긴 분류에 같은 이름이 있어요. 분류 관리에서 다시 보이게 하세요.')
    }
    if (same) throw new LedgerError('이미 있는 분류예요.')
    return trimmed
  }

  const alive = (state: LedgerState) => state.transactions.filter((t) => t.deletedAt === null)

  return {
    async listCategories(): Promise<Category[]> {
      return [...load().categories].sort((a, b) => a.sortOrder - b.sortOrder)
    },

    /** 같은 유형 맨 뒤에 새 분류를 붙인다 */
    async createCategory(input: NewCategoryInput): Promise<Category> {
      if (input.type !== 'income' && input.type !== 'expense') {
        throw new LedgerError('수입인지 지출인지 고르세요.')
      }
      const state = load()
      const name = validateCategoryName(state, input.type, input.name)
      const orders = state.categories.filter((c) => c.type === input.type).map((c) => c.sortOrder)
      const category: Category = {
        id: newId(),
        type: input.type,
        name,
        sortOrder: orders.length > 0 ? Math.max(...orders) + 1 : 0,
        hidden: false,
        excludeFromTotal: input.type === 'expense' && input.excludeFromTotal === true,
      }
      state.categories.push(category)
      save(state)
      return category
    },

    /** 이름·숨김·합계 제외를 고친다. 분류는 지우지 않는다(내역이 가리키고 있으므로) */
    async updateCategory(id: string, patch: CategoryPatch): Promise<Category> {
      const state = load()
      const index = state.categories.findIndex((c) => c.id === id)
      if (index < 0) throw new LedgerError('없는 분류입니다.')
      const current = state.categories[index]
      const next: Category = { ...current }
      if (patch.name !== undefined) {
        next.name = validateCategoryName(state, current.type, patch.name, id)
      }
      if (patch.hidden !== undefined) {
        // 모두 숨기면 그 유형으로 기록할 수 없으니 마지막 하나는 남긴다
        const othersVisible = state.categories.some(
          (c) => c.type === current.type && c.id !== id && !c.hidden,
        )
        if (patch.hidden && !current.hidden && !othersVisible) {
          throw new LedgerError('보이는 분류가 하나는 있어야 해요.')
        }
        next.hidden = patch.hidden
      }
      if (patch.excludeFromTotal !== undefined) {
        next.excludeFromTotal = current.type === 'expense' && patch.excludeFromTotal
      }
      state.categories[index] = next
      save(state)
      return next
    },

    async listTransactions(month: YearMonth): Promise<Transaction[]> {
      return alive(load()).filter((t) => isInMonth(t.date, month))
    },

    /** 분류별 사용 횟수. 입력 화면에서 자주 쓴 분류를 앞에 둘 때 쓴다 */
    async categoryUsage(): Promise<Record<string, number>> {
      const usage: Record<string, number> = {}
      for (const t of alive(load())) usage[t.categoryId] = (usage[t.categoryId] ?? 0) + 1
      return usage
    },

    /** 지금까지 쓴 결제수단 라벨. 최근에 쓴 것부터 */
    async paymentMethods(): Promise<string[]> {
      const seen = new Set<string>()
      const recent = [...alive(load())].sort((a, b) =>
        a.updatedAt < b.updatedAt ? 1 : a.updatedAt > b.updatedAt ? -1 : 0,
      )
      for (const t of recent) if (t.paymentMethod) seen.add(t.paymentMethod)
      return [...seen]
    },

    async createTransaction(input: TransactionInput): Promise<Transaction> {
      const state = load()
      const stamp = now().toISOString()
      const tx: Transaction = {
        ...validate(state, input),
        id: newId(),
        createdAt: stamp,
        updatedAt: stamp,
        deletedAt: null,
      }
      state.transactions.push(tx)
      save(state)
      return tx
    },

    async updateTransaction(id: string, input: TransactionInput): Promise<Transaction> {
      const state = load()
      const index = state.transactions.findIndex((t) => t.id === id && t.deletedAt === null)
      if (index < 0) throw new LedgerError('이미 지워진 내역입니다.')
      const tx: Transaction = {
        ...state.transactions[index],
        ...validate(state, input),
        updatedAt: now().toISOString(),
      }
      state.transactions[index] = tx
      save(state)
      return tx
    },

    /** 휴지통으로 보낸다(deletedAt 기록). 실제 삭제는 하지 않는다 */
    async deleteTransaction(id: string): Promise<void> {
      const state = load()
      const tx = state.transactions.find((t) => t.id === id && t.deletedAt === null)
      if (!tx) return
      tx.deletedAt = now().toISOString()
      save(state)
    },
  }
}

export type Ledger = ReturnType<typeof createLocalLedger>
