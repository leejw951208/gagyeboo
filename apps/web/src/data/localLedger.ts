import {
  daysInMonth,
  isInMonth,
  isValidIsoDate,
  monthOf,
  oneYearBefore,
  type IsoDate,
  type YearMonth,
} from '../lib/date'
import { isValidAmount } from '../lib/money'
import {
  endMonthBefore,
  firstOccurrenceAfter,
  isOccurrence,
  occurrencesBetween,
  type RecurrencePattern,
} from '../lib/recurring'
import { defaultCategories } from './defaultCategories'
import type {
  Category,
  CategoryPatch,
  CategoryReferences,
  DeletePreview,
  MonthEntry,
  NewCategoryInput,
  NewRecurringInput,
  RecurringRule,
  RuleContent,
  RuleValues,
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

// version은 올리지 않고 필드만 더한다. 올리면 서비스 워커에 남은 예전 앱이
// 새 데이터를 깨진 것으로 보고 빈 장부로 시작하기 때문이다.
interface LedgerState {
  version: 1
  categories: Category[]
  transactions: Transaction[]
  recurringRules: RecurringRule[]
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
    Array.isArray(v.transactions) &&
    // 반복 항목 칸 하나가 비정상이라고 장부 전체를 버리지 않는다. normalize가 []로 채운다
    (v.recurringRules == null || Array.isArray(v.recurringRules))
  )
}

/** 반복 기능 이전 데이터에는 없는 필드를 기본값으로 채운다 */
function normalize(state: LedgerState): LedgerState {
  return {
    ...state,
    recurringRules: state.recurringRules ?? [],
    transactions: state.transactions.map((t) => ({
      ...t,
      recurringRuleId: t.recurringRuleId ?? null,
      occurrenceDate: t.occurrenceDate ?? null,
    })),
  }
}

export const patternOf = (rule: RecurringRule): RecurrencePattern => ({
  frequency: rule.frequency,
  anchorDate: rule.anchorDate,
  endMonth: rule.endMonth,
})

/** 회차 date에 쓸 내용. from <= date인 마지막 이력 */
export function valuesAt(rule: RecurringRule, date: IsoDate): RuleValues {
  let current = rule.values[0]
  for (const v of rule.values) if (v.from <= date) current = v
  return current
}

const occurrenceKey = (ruleId: string, occurrenceDate: IsoDate) => `${ruleId}|${occurrenceDate}`

/** 저장하지 않고 계산한 예정 회차의 id 머리 */
const VIRTUAL_ID_PREFIX = 'rule:'

/** 저장하지 않고 계산한 예정 회차인지. 이런 내역은 id로 고치거나 지울 수 없다 */
export const isVirtualEntry = (tx: Pick<Transaction, 'id'>) => tx.id.startsWith(VIRTUAL_ID_PREFIX)

const QUOTA_ERRORS = new Set(['QuotaExceededError', 'NS_ERROR_DOM_QUOTA_REACHED'])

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
        if (isLedgerState(parsed)) return normalize(parsed)
      } catch {
        // 아래에서 원본을 보관한 뒤 새로 시작한다
      }
      // 읽을 수 없는 데이터는 지우지 않고 따로 보관해 둔다
      storage.setItem(`${STORAGE_KEY}:broken:${now().getTime()}`, raw)
    }
    const fresh: LedgerState = {
      version: 1,
      categories: defaultCategories(),
      transactions: [],
      recurringRules: [],
    }
    save(fresh)
    return fresh
  }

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

  /** 날짜를 뺀 내용 검증. 거래와 반복 회차가 같이 쓴다 */
  function validateContent(state: LedgerState, input: RuleContent): RuleContent {
    if (input.type !== 'income' && input.type !== 'expense') {
      throw new LedgerError('수입인지 지출인지 고르세요.')
    }
    if (!isValidAmount(input.amount)) throw new LedgerError('금액을 1원 이상 정수로 입력하세요.')
    const category = state.categories.find((c) => c.id === input.categoryId)
    if (!category || category.type !== input.type) throw new LedgerError('분류를 고르세요.')
    return {
      type: input.type,
      amount: input.amount,
      categoryId: input.categoryId,
      paymentMethod: cleanText(input.paymentMethod, PAYMENT_MAX),
      memo: cleanText(input.memo, MEMO_MAX),
    }
  }

  function validate(state: LedgerState, input: TransactionInput): TransactionInput {
    const content = validateContent(state, input)
    if (!isValidIsoDate(input.date)) throw new LedgerError('날짜를 확인하세요.')
    return { ...content, date: input.date }
  }

  /** 날짜가 오늘 이하인 회차 중 아직 없는 것을 저장한다. 지운 회차도 '있는 것'으로 본다 */
  function fill(state: LedgerState, today: IsoDate): number {
    const existing = new Set(
      state.transactions
        .filter((t) => t.recurringRuleId !== null && t.occurrenceDate !== null)
        .map((t) => occurrenceKey(t.recurringRuleId!, t.occurrenceDate!)),
    )
    let created = 0
    for (const rule of state.recurringRules) {
      for (const occ of occurrencesBetween(patternOf(rule), rule.anchorDate, today)) {
        if (existing.has(occurrenceKey(rule.id, occ))) continue
        const { from: _from, ...content } = valuesAt(rule, occ)
        const stamp = now().toISOString()
        state.transactions.push({
          ...content,
          date: occ,
          id: newId(),
          recurringRuleId: rule.id,
          occurrenceDate: occ,
          createdAt: stamp,
          updatedAt: stamp,
          deletedAt: null,
        })
        existing.add(occurrenceKey(rule.id, occ))
        created += 1
      }
    }
    return created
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

  function findRule(state: LedgerState, ruleId: string): RecurringRule {
    const rule = state.recurringRules.find((r) => r.id === ruleId)
    if (!rule) throw new LedgerError('없는 반복 항목입니다.')
    return rule
  }

  function assertOccurrence(rule: RecurringRule, occurrenceDate: IsoDate) {
    if (!isOccurrence(patternOf(rule), occurrenceDate)) throw new LedgerError('반복 회차가 아닙니다.')
  }

  /**
   * 그 반복 항목의 살아 있는 저장 내역 중 회차가 from 이후인 것.
   * keepRecordedBy를 주면 날짜가 그날 이하인(이미 기록된) 내역은 뺀다.
   * 반복 항목 화면에서 하는 일(고치기·끝내기·종료 변경)은 기록된 내역을 건드리지 않아야 해서 쓴다.
   * 예: 12월 월급을 '이 내역만'으로 11월 28일로 옮겨 두면, 회차는 12월이지만 이미 기록된 내역이다.
   */
  const storedFrom = (
    state: LedgerState,
    ruleId: string,
    from: IsoDate,
    keepRecordedBy: IsoDate | null = null,
  ) =>
    alive(state).filter(
      (t) =>
        t.recurringRuleId === ruleId &&
        t.occurrenceDate !== null &&
        t.occurrenceDate >= from &&
        (keepRecordedBy === null || t.date > keepRecordedBy),
    )

  /** '이후 내역도 모두 바꾸기': 그 회차부터 새 내용. 저장된 이후 내역도 내용만 덮어쓴다(날짜는 그대로) */
  function applyFrom(
    state: LedgerState,
    rule: RecurringRule,
    from: IsoDate,
    content: RuleContent,
    keepRecordedBy: IsoDate | null = null,
  ) {
    const stamp = now().toISOString()
    rule.values = [...rule.values.filter((v) => v.from < from), { from, ...content }]
    rule.updatedAt = stamp
    for (const t of storedFrom(state, rule.id, from, keepRecordedBy)) {
      Object.assign(t, content, { updatedAt: stamp })
    }
  }

  /** 그 회차부터 끝낸다. 첫 회차면 반복 항목을 없앤다. 저장된 이후 내역은 휴지통으로 */
  function cutFrom(
    state: LedgerState,
    rule: RecurringRule,
    from: IsoDate,
    keepRecordedBy: IsoDate | null = null,
  ) {
    const stamp = now().toISOString()
    for (const t of storedFrom(state, rule.id, from, keepRecordedBy)) t.deletedAt = stamp
    const endMonth = endMonthBefore(patternOf(rule), from)
    if (endMonth === null) {
      state.recurringRules = state.recurringRules.filter((r) => r.id !== rule.id)
      return
    }
    rule.endMonth = endMonth
    rule.values = rule.values.filter((v) => v.from < from)
    rule.updatedAt = stamp
  }

  /** 오늘 이후의 다음 회차. 없으면 끝난 반복 */
  const nextOf = (rule: RecurringRule, today: IsoDate) => firstOccurrenceAfter(patternOf(rule), today)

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

    async categoryReferences(id: string): Promise<CategoryReferences> {
      const state = load()
      return {
        transactions: alive(state).filter((t) => t.categoryId === id).length,
        rules: state.recurringRules.filter((r) => r.values.some((v) => v.categoryId === id)).length,
      }
    },

    /**
     * 분류를 지운다. 그 분류를 쓰는 내역(휴지통 포함)과 반복 항목 이력이 있으면 moveTo로 옮긴 뒤 지운다.
     * 옮긴 내역의 updatedAt은 그대로 둔다(분류 정리일 뿐이고, 결제수단 추천 순서가 흔들리지 않게).
     */
    async deleteCategory(id: string, moveTo: string | null): Promise<void> {
      const state = load()
      const category = state.categories.find((c) => c.id === id)
      if (!category) throw new LedgerError('없는 분류입니다.')
      const othersVisible = state.categories.some(
        (c) => c.type === category.type && c.id !== id && !c.hidden,
      )
      if (!othersVisible) throw new LedgerError('보이는 분류가 하나는 있어야 해요.')
      const used =
        state.transactions.some((t) => t.categoryId === id) ||
        state.recurringRules.some((r) => r.values.some((v) => v.categoryId === id))
      if (used) {
        if (moveTo === null) throw new LedgerError('옮길 분류를 고르세요.')
        const target = state.categories.find((c) => c.id === moveTo)
        if (!target || target.type !== category.type || target.id === id) {
          throw new LedgerError('같은 유형의 다른 분류를 고르세요.')
        }
        for (const t of state.transactions) if (t.categoryId === id) t.categoryId = moveTo
        for (const rule of state.recurringRules) {
          for (const v of rule.values) if (v.categoryId === id) v.categoryId = moveTo
        }
      }
      state.categories = state.categories.filter((c) => c.id !== id)
      save(state)
    },

    async listRecurringRules(): Promise<RecurringRule[]> {
      return [...load().recurringRules].sort((a, b) =>
        a.createdAt < b.createdAt ? -1 : a.createdAt > b.createdAt ? 1 : 0,
      )
    },

    /** 반복 항목을 만들고, 날짜가 지난 회차는 바로 채운다 */
    async createRecurringRule(input: NewRecurringInput, today: IsoDate): Promise<RecurringRule> {
      if (input.frequency !== 'monthly' && input.frequency !== 'yearly') {
        throw new LedgerError('반복 주기를 고르세요.')
      }
      const state = load()
      const { date: anchorDate, ...content } = validate(state, input.transaction)
      if (anchorDate < oneYearBefore(today)) {
        throw new LedgerError('첫 날짜는 1년 전까지 고를 수 있어요.')
      }
      const endMonth = input.endMonth
      if (endMonth !== null) {
        if (endMonth < monthOf(anchorDate)) throw new LedgerError('종료는 시작보다 이를 수 없어요.')
        if (input.frequency === 'yearly' && endMonth.slice(5) !== anchorDate.slice(5, 7)) {
          throw new LedgerError('매년 반복의 종료는 연도로 고르세요.')
        }
      }
      const stamp = now().toISOString()
      const rule: RecurringRule = {
        id: newId(),
        frequency: input.frequency,
        anchorDate,
        endMonth,
        values: [{ from: anchorDate, ...content }],
        createdAt: stamp,
        updatedAt: stamp,
      }
      state.recurringRules.push(rule)
      fill(state, today)
      save(state)
      return rule
    },

    /**
     * 날짜가 지난 회차를 채운다. 앱을 열 때와 다시 화면에 나타날 때 부른다.
     * 서버가 생기면 이 일은 서버 스케줄러가 맡는다.
     * 불러오기 → 채우기 → 저장 사이에 await가 없어 한 번에 끝난다.
     */
    async runRecurring(today: IsoDate): Promise<number> {
      const state = load()
      const created = fill(state, today)
      if (created > 0) save(state)
      return created
    },

    /** 그 달의 내역 + 날짜가 오기 전인 반복 회차(예정, 저장하지 않고 계산) */
    async listMonthEntries(month: YearMonth, today: IsoDate): Promise<MonthEntry[]> {
      const state = load()
      const stored: MonthEntry[] = alive(state)
        .filter((t) => isInMonth(t.date, month))
        .map((t) => ({ ...t, planned: t.recurringRuleId !== null && t.date > today }))
      const existing = new Set(
        state.transactions
          .filter((t) => t.recurringRuleId !== null && t.occurrenceDate !== null)
          .map((t) => occurrenceKey(t.recurringRuleId!, t.occurrenceDate!)),
      )
      const [y, m] = month.split('-').map(Number)
      const planned: MonthEntry[] = []
      for (const rule of state.recurringRules) {
        const occs = occurrencesBetween(
          patternOf(rule),
          `${month}-01`,
          `${month}-${String(daysInMonth(y, m)).padStart(2, '0')}`,
        )
        for (const occ of occs) {
          if (occ <= today || existing.has(occurrenceKey(rule.id, occ))) continue
          const { from: _from, ...content } = valuesAt(rule, occ)
          planned.push({
            ...content,
            date: occ,
            id: `${VIRTUAL_ID_PREFIX}${rule.id}:${occ}`,
            recurringRuleId: rule.id,
            occurrenceDate: occ,
            createdAt: rule.updatedAt,
            updatedAt: rule.updatedAt,
            deletedAt: null,
            planned: true,
          })
        }
      }
      return [...stored, ...planned]
    },

    /** '이 내역만 저장': 그 회차 하나만 바꾼다. 예정 회차면 고친 값으로 미리 저장해 둔다 */
    async saveOccurrence(
      ruleId: string,
      occurrenceDate: IsoDate,
      input: TransactionInput,
    ): Promise<Transaction> {
      const state = load()
      findRule(state, ruleId)
      const stored = alive(state).find(
        (t) => t.recurringRuleId === ruleId && t.occurrenceDate === occurrenceDate,
      )
      // 이미 저장된 회차는 반복이 끝난 뒤(종료 밖)에도 그 내역만은 고칠 수 있다
      if (!stored) assertOccurrence(findRule(state, ruleId), occurrenceDate)
      const values = validate(state, input)
      const stamp = now().toISOString()
      if (stored) {
        Object.assign(stored, values, { updatedAt: stamp })
        save(state)
        return stored
      }
      const tx: Transaction = {
        ...values,
        id: newId(),
        recurringRuleId: ruleId,
        occurrenceDate,
        createdAt: stamp,
        updatedAt: stamp,
        deletedAt: null,
      }
      state.transactions.push(tx)
      save(state)
      return tx
    },

    /** '이후 내역도 모두 바꾸기' */
    async updateFromOccurrence(
      ruleId: string,
      occurrenceDate: IsoDate,
      content: RuleContent,
    ): Promise<RecurringRule> {
      const state = load()
      const rule = findRule(state, ruleId)
      assertOccurrence(rule, occurrenceDate)
      applyFrom(state, rule, occurrenceDate, validateContent(state, content))
      save(state)
      return rule
    },

    async previewDeleteFrom(
      ruleId: string,
      occurrenceDate: IsoDate,
      today: IsoDate,
    ): Promise<DeletePreview> {
      const state = load()
      const rule = findRule(state, ruleId)
      assertOccurrence(rule, occurrenceDate)
      return {
        first: occurrenceDate === rule.anchorDate,
        endMonth: endMonthBefore(patternOf(rule), occurrenceDate),
        // 날짜가 지난 것만 '기록된' 내역이다. 미리 고쳐 둔 예정 회차는 세지 않는다
        recordedCount: storedFrom(state, ruleId, occurrenceDate).filter((t) => t.date <= today)
          .length,
      }
    },

    /** 그 회차부터 이후를 모두 지우고 반복을 끝낸다 */
    async deleteFromOccurrence(ruleId: string, occurrenceDate: IsoDate): Promise<void> {
      const state = load()
      const rule = findRule(state, ruleId)
      assertOccurrence(rule, occurrenceDate)
      cutFrom(state, rule, occurrenceDate)
      save(state)
    },

    /**
     * 반복 항목 화면에서 고치기. content가 있으면 다음 회차부터 '이후 모두'와 같다.
     * 종료는 다음 회차의 달보다 이를 수 없다(이미 기록된 내역이 잘리지 않게).
     */
    async updateRule(
      ruleId: string,
      change: { content: RuleContent | null; endMonth: YearMonth | null },
      today: IsoDate,
    ): Promise<RecurringRule> {
      const state = load()
      const rule = findRule(state, ruleId)
      const next = nextOf(rule, today)
      if (next === null) throw new LedgerError('이미 끝난 반복이에요.')
      const { endMonth } = change
      if (endMonth !== null) {
        if (endMonth < monthOf(next)) {
          throw new LedgerError('종료는 다음 회차가 있는 달보다 이를 수 없어요.')
        }
        if (rule.frequency === 'yearly' && endMonth.slice(5) !== rule.anchorDate.slice(5, 7)) {
          throw new LedgerError('매년 반복의 종료는 연도로 고르세요.')
        }
      }
      if (change.content) {
        applyFrom(state, rule, next, validateContent(state, change.content), today)
      }
      const previousEnd = rule.endMonth
      rule.endMonth = endMonth
      rule.updatedAt = now().toISOString()
      // 종료를 앞당겨 범위 밖이 된, 미리 고쳐 둔 예정 회차는 휴지통으로(이미 기록된 내역은 그대로)
      if (endMonth !== null) {
        for (const t of storedFrom(state, rule.id, next, today)) {
          if (monthOf(t.occurrenceDate!) > endMonth) t.deletedAt = rule.updatedAt
        }
      }
      // 종료를 늦추거나 없애면 다시 열린 기간의, 범위 밖이라 지웠던 회차를 비운다.
      // 지운 회차는 다시 만들지 않는 규칙 때문에 그 자리만 영영 빈 채로 남지 않게 하려는 것이다.
      // 진행 중인 반복만 여기 오므로 다시 열린 기간은 모두 오늘 이후다.
      if (previousEnd !== null && (endMonth === null || endMonth > previousEnd)) {
        state.transactions = state.transactions.filter(
          (t) =>
            !(
              t.recurringRuleId === rule.id &&
              t.deletedAt !== null &&
              t.occurrenceDate !== null &&
              monthOf(t.occurrenceDate) > previousEnd &&
              (endMonth === null || monthOf(t.occurrenceDate) <= endMonth)
            ),
        )
      }
      save(state)
      return rule
    },

    /** '반복 끝내기': 다음 회차부터 지운다. 이미 기록된 내역은 남는다 */
    async endRule(ruleId: string, today: IsoDate): Promise<void> {
      const state = load()
      const rule = findRule(state, ruleId)
      const next = nextOf(rule, today)
      if (next === null) throw new LedgerError('이미 끝난 반복이에요.')
      cutFrom(state, rule, next, today)
      save(state)
    },

    /** 끝난 반복을 목록에서 지운다. 이미 기록된 내역은 그대로 둔다 */
    async removeRule(ruleId: string, today: IsoDate): Promise<void> {
      const state = load()
      const rule = findRule(state, ruleId)
      if (nextOf(rule, today) !== null) {
        throw new LedgerError('진행 중인 반복은 반복 끝내기로 끝내세요.')
      }
      state.recurringRules = state.recurringRules.filter((r) => r.id !== ruleId)
      save(state)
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
        recurringRuleId: null,
        occurrenceDate: null,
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
