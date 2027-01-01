import { DEFAULT_CATEGORIES } from '../defaultCategories.js'
import { CATEGORY_LIMIT_ERROR, INCOME_LIMIT_ERROR } from './categoryLimit.js'
import {
  CATEGORY_COLOR_ERROR,
  CATEGORY_ICON_ERROR,
  categoryLetters,
  isCategoryColor,
  type CategoryColor,
} from './categoryStyle.js'
import {
  addDays,
  addMonths,
  daysInMonth,
  isInMonth,
  isValidIsoDate,
  isValidYearMonth,
  monthOf,
  type IsoDate,
  type YearMonth,
} from './date.js'
import { linesInMonth } from './allocation.js'
import { EXCLUDE_ERROR, summarize } from './ledger.js'
import { CATEGORY_NAME_MAX, PERSON_NAME_MAX } from './limits.js'
import { CANCEL_LOOKBACK_DAYS, DRAFTS_MAX, MERCHANT_MAX, merchantKey } from './merchant.js'
import { MAX_AMOUNT, isValidAmount } from './money.js'
import {
  ALLOCATION_LINE_ERROR,
  BASE_LINES,
  DEFAULT_OWNER,
  DEFAULT_PEOPLE,
  LEGACY_PEOPLE,
  OWNER_ERROR,
  SHARED_LABEL,
  SHARED_OWNER,
  allocationLineKeys,
  isOwnerLine,
  ownerChoices,
  type AllocationLineKey,
  type Owner,
} from './owner.js'
import {
  endMonthBefore,
  firstDateError,
  firstOccurrenceAfter,
  isOccurrence,
  occurrencesBetween,
  type RecurrencePattern,
} from './recurring.js'
import { SEARCH_LIMIT, searchMatcher, searchQueryError } from './search.js'
import type {
  Allocation,
  AllocationLine,
  Category,
  CategoryPatch,
  CategoryReferences,
  DeletePreview,
  DraftLookup,
  DraftQuery,
  DraftsApply,
  Frequency,
  ImportCounts,
  LedgerState,
  MonthAllocation,
  MonthEntry,
  MonthTotals,
  NewCategoryInput,
  NewRecurringInput,
  Person,
  PersonPatch,
  PersonReferences,
  RecurringRule,
  RuleContent,
  RuleValues,
  SearchResult,
  Transaction,
  TransactionInput,
  TransactionType,
} from './types.js'

// 장부 규칙(분류·내역·반복·분배). 저장소를 모른다.
// 서버가 DB 저장소로 코어를 돌린다(서버에 붙기 전에는 화면이 브라우저 저장소로 같은 코어를 돌렸다).
// 함수마다 store.load()로 장부 전체를 읽어 고친 뒤 store.save()로 통째로 넘긴다.

/**
 * 장부 전체를 읽고 쓰는 저장소. 아직 아무것도 없으면(처음) load가 freshLedgerState로 만든 장부를 돌려준다.
 * 장부 함수 한 번을 다른 작업과 겹치지 않게 하는 것은 저장소가 아니라 부르는 쪽 몫이다.
 * 읽기만 하거나 오류로 끝나는 함수는 save 없이 load만 하므로, load·save 단위가 아니라 함수 호출 전체를 감싸야 한다
 * (화면은 작업을 하나씩 돌리고, 서버는 트랜잭션과 잠금으로 감싼다).
 */
export interface LedgerStore {
  load(): Promise<LedgerState>
  save(state: LedgerState): Promise<void>
}

export interface LedgerOptions {
  now?: () => Date
  newId?: () => string
}

/** invalid: 입력이 규칙에 맞지 않음, not_found: 없는 분류·반복 항목·내역, conflict: 이미 있음 */
export type LedgerErrorKind = 'invalid' | 'not_found' | 'conflict'

/** 화면에 그대로 보여 줄 문구를 담은 오류. 서버는 kind로 상태 코드(400·404·409)를 고른다 */
export class LedgerError extends Error {
  readonly kind: LedgerErrorKind

  constructor(message: string, kind: LedgerErrorKind = 'invalid') {
    super(message)
    this.kind = kind
  }
}

const MEMO_MAX = 200
const PAYMENT_MAX = 30

/** 옛 기록 가져오기에서 서버 장부에 이미 기록이 있을 때 */
const IMPORT_CONFLICT = '서버 장부에 이미 기록이 있어 옮길 수 없어요.'
/** 옛 기록 가져오기에서 옛 장부가 규칙에 맞지 않을 때. 뒤에 어디가 틀렸는지 붙인다 */
const IMPORT_BROKEN = '옮길 수 없는 기록이 있어요.'
const DUPLICATE_ID = '같은 id가 여러 번 있어요.'
/** 화면이 정해 보낸 새 내역 id가 uuid 모양이 아닐 때 */
export const TRANSACTION_ID_ERROR = '내역 id를 확인하세요.'
/** uuid 모양(8-4-4-4-12자리 16진수). DB 내역 id 칸이 uuid다 */
const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
const TOO_MANY_DRAFTS = `한 번에 ${DRAFTS_MAX}건까지 할 수 있어요.`
const STAMP_ERROR = '기록 시각을 확인하세요.'

/** 분배를 시작할 때 같은 이름의 지출 분류가 없으면 만든다. 보내 둔 돈을 기록할 자리다(내역에 쓰는 분류) */
const ALLOCATION_CATEGORIES = [
  { name: '투자', excludeFromTotal: true },
  { name: '용돈', excludeFromTotal: false },
]

/** 공용·예산 줄 이름과 헷갈리지 않게 사람 이름으로 쓰지 않는 말 */
const RESERVED_NAMES = [SHARED_LABEL, '고정비', '저축·투자', '전체']

/** 이름 비교용. 앞뒤 공백과 대소문자를 무시한다 */
const nameKey = (name: string) => name.trim().toLowerCase()

/** 공통 패키지는 DOM·Node 타입 없이 빌드한다. 브라우저와 Node 모두 전역 Web Crypto가 있다 */
const webCrypto = () =>
  (globalThis as unknown as { crypto: { getRandomValues<T extends Uint8Array>(array: T): T } })
    .crypto

/** randomUUID는 https·localhost에서만 되므로 getRandomValues로 UUID v4를 만든다 */
export function uuidV4(): string {
  const b = webCrypto().getRandomValues(new Uint8Array(16))
  b[6] = (b[6] & 0x0f) | 0x40
  b[8] = (b[8] & 0x3f) | 0x80
  const hex = [...b].map((x) => x.toString(16).padStart(2, '0')).join('')
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`
}

/**
 * 기본 분류와 사람만 담은 빈 장부. 저장소가 비어 있을 때(처음) 쓴다.
 * 분류 id는 저장소가 정한다: 화면은 예전 데이터와 맞춰 'expense-1'처럼, 서버는 uuid.
 */
export function freshLedgerState(
  makeCategoryId: (type: TransactionType, indexWithinType: number) => string,
): LedgerState {
  const counts: Record<TransactionType, number> = { income: 0, expense: 0 }
  return {
    version: 1,
    categories: DEFAULT_CATEGORIES.map((c) => ({
      id: makeCategoryId(c.type, counts[c.type]++),
      type: c.type,
      name: c.name,
      sortOrder: c.sortOrder,
      excludeFromTotal: c.excludeFromTotal,
      icon: null,
      color: null,
      monthlyLimit: null,
    })),
    people: DEFAULT_PEOPLE.map((p) => ({ ...p })),
    transactions: [],
    recurringRules: [],
    allocations: [],
  }
}

export const patternOf = (rule: RecurringRule): RecurrencePattern => ({
  frequency: rule.frequency,
  anchorDate: rule.anchorDate,
  endMonth: rule.endMonth,
  monthEnd: rule.monthEnd,
})

/** 회차 date에 쓸 내용. from <= date인 마지막 이력 */
export function valuesAt(rule: RecurringRule, date: IsoDate): RuleValues {
  let current = rule.values[0]
  for (const v of rule.values) if (v.from <= date) current = v
  return current
}

const occurrenceKey = (ruleId: string, occurrenceDate: IsoDate) => `${ruleId}|${occurrenceDate}`

/** 다시 만들지 않을 회차: 저장된 내역(휴지통 포함)이 있거나, 휴지통 비우기로 내역까지 지운 회차 */
const takenOccurrences = (state: LedgerState) =>
  new Set([
    ...state.transactions
      .filter((t) => t.recurringRuleId !== null && t.occurrenceDate !== null)
      .map((t) => occurrenceKey(t.recurringRuleId!, t.occurrenceDate!)),
    ...state.recurringRules.flatMap((r) => r.skippedDates.map((d) => occurrenceKey(r.id, d))),
  ])

/** 저장하지 않고 계산한 예정 회차의 id 머리 */
const VIRTUAL_ID_PREFIX = 'rule:'

/** 저장하지 않고 계산한 예정 회차인지. 이런 내역은 id로 고치거나 지울 수 없다 */
export const isVirtualEntry = (tx: Pick<Transaction, 'id'>) => tx.id.startsWith(VIRTUAL_ID_PREFIX)

/** 거래일이 늦은 것이 앞, 같은 날은 나중에 적은 것이 앞 */
const latestFirst = (a: Transaction, b: Transaction) =>
  (a.date < b.date ? 1 : a.date > b.date ? -1 : 0) ||
  (a.createdAt < b.createdAt ? 1 : a.createdAt > b.createdAt ? -1 : 0)

/** 검증한 반복 회차 내용. 몫·지출 1건 합계 제외까지 정해져 있다 */
type ValidContent = RuleContent & { owner: Owner; excludeFromTotal: boolean }

/** 검증한 거래 입력. 가맹점(null이면 없음)·몫·지출 1건 합계 제외까지 정해져 있다 */
type ValidInput = TransactionInput & { merchant: string | null; owner: Owner; excludeFromTotal: boolean }

/** 입력에 빠진 칸(가맹점·몫·합계 제외)을 채울 지금 값. 새로 만들 때는 가맹점 없음·공용·합계에 넣음 */
interface CurrentValues {
  merchant: string | null
  owner: Owner
  excludeFromTotal: boolean
}

/** 날짜를 뺀 내용에서 빠진 칸(몫·합계 제외)을 채울 지금 값 */
type CurrentContent = Pick<CurrentValues, 'owner' | 'excludeFromTotal'>

const NEW_VALUES: CurrentValues = { merchant: null, owner: DEFAULT_OWNER, excludeFromTotal: false }

function cleanText(value: string | null, max: number): string | null {
  const trimmed = value?.trim() ?? ''
  return trimmed === '' ? null : trimmed.slice(0, max)
}

/** 몫: 빠지면(undefined) current를 그대로 쓰고, 있으면 공용이나 목록의 사람만. 뺀 사람은 이미 그 사람 몫일 때만 */
function checkOwner(people: readonly Person[], owner: unknown, current: Owner): Owner {
  if (owner === undefined || owner === current) return current
  if (owner === SHARED_OWNER) return SHARED_OWNER
  const person = people.find((p) => p.id === owner)
  if (!person || person.hiddenMonth !== null) throw new LedgerError(OWNER_ERROR)
  return person.id
}

/**
 * 지출 1건 합계 제외: 빠지면(undefined) current를 그대로 쓰고, 있으면 boolean만. 수입은 늘 false.
 * current는 옛 브라우저 장부의 반복 이력처럼 값이 없을 수 있어 true일 때만 켜진 것으로 본다
 */
function checkExclude(type: TransactionType, value: unknown, current: boolean): boolean {
  if (value === undefined) return type === 'expense' && current === true
  if (typeof value !== 'boolean') throw new LedgerError(EXCLUDE_ERROR)
  return type === 'expense' && value
}

/** 매월 말일 반복은 매월만, 첫 날짜는 그달 말일 */
function checkMonthEnd(frequency: Frequency, anchorDate: IsoDate) {
  if (frequency !== 'monthly') throw new LedgerError('말일 자동 기록은 매월만 고를 수 있어요.')
  const [y, m, d] = anchorDate.split('-').map(Number)
  if (d !== daysInMonth(y, m)) throw new LedgerError('말일 자동 기록은 첫 날짜를 그달 말일로 고르세요.')
}

/** 반복 종료 달 검증. 만들 때와 옛 기록을 가져올 때 같이 쓴다 */
function checkEndMonth(frequency: Frequency, anchorDate: IsoDate, endMonth: YearMonth) {
  if (endMonth < monthOf(anchorDate)) throw new LedgerError('종료는 시작보다 이를 수 없어요.')
  if (frequency === 'yearly' && endMonth.slice(5) !== anchorDate.slice(5, 7)) {
    throw new LedgerError('매년 자동 기록의 종료는 연도로 고르세요.')
  }
}

/** 분류 표시 글자: 그 이름에 있는 글자나 null(기본 글자) */
function checkIcon(icon: string | null, name: string): string | null {
  if (icon !== null && !categoryLetters(name).includes(icon)) throw new LedgerError(CATEGORY_ICON_ERROR)
  return icon
}

/** 분류 색: 목록(CATEGORY_COLORS) 안의 키나 null(기본 모양) */
function checkColor(color: CategoryColor | null): CategoryColor | null {
  if (color !== null && !isCategoryColor(color)) throw new LedgerError(CATEGORY_COLOR_ERROR)
  return color
}

/** 분류 월 한도: 지출 분류만, 1원 이상 정수(금액 상한 이하). null이면 한도 없음 */
function checkLimit(type: TransactionType, limit: number | null): number | null {
  if (limit === null) return null
  if (type !== 'expense') throw new LedgerError(INCOME_LIMIT_ERROR)
  if (!isValidAmount(limit)) throw new LedgerError(CATEGORY_LIMIT_ERROR)
  return limit
}

/** 작성·수정·삭제 시각(ISO 문자열). 읽을 수 없는 시각은 DB에 넣을 수 없다 */
function checkStamp(value: string): string {
  if (typeof value !== 'string' || Number.isNaN(Date.parse(value))) {
    throw new LedgerError(STAMP_ERROR)
  }
  return value
}

/**
 * 분배 줄 검증. 분배 저장과 옛 기록 가져오기가 같이 쓴다.
 * 그 달의 줄(keys, allocationLineKeys)이 줄마다 한 번씩 있어야 하고(순서는 상관없이 받아 keys 순서로 둔다),
 * 계획 금액은 0 이상 정수(금액 상한 이하). 하루 금액 보기는 공용·사람 줄만 두고 빠지면 꺼짐, 고정·저축·투자 줄에는 없다
 */
function checkLines(lines: readonly AllocationLine[], keys: readonly AllocationLineKey[]): AllocationLine[] {
  if (!Array.isArray(lines) || lines.length !== keys.length) {
    throw new LedgerError(ALLOCATION_LINE_ERROR)
  }
  const byLine = new Map(lines.map((l) => [l.line, l]))
  return keys.map((line) => {
    const given = byLine.get(line)
    if (!given) throw new LedgerError(ALLOCATION_LINE_ERROR)
    const { amount, daily } = given
    if (!Number.isSafeInteger(amount) || amount < 0 || amount > MAX_AMOUNT) {
      throw new LedgerError('예산 금액을 확인하세요.')
    }
    const dailyError = isOwnerLine(line)
      ? daily !== undefined && typeof daily !== 'boolean'
      : daily !== undefined && daily !== false
    if (dailyError) throw new LedgerError('하루 금액 보기 여부를 확인하세요.')
    return isOwnerLine(line) ? { line, amount, daily: daily === true } : { line, amount }
  })
}

/**
 * 장부의 모든 id(분류·내역·반복)를 새로 만들고, 서로의 참조를 새 id로 잇는다.
 * 같은 옛 id는 같은 새 id가 된다: 목록에서 지운 반복의 회차들은 함께 같은 새 반복 id를 갖는다.
 * 사람 id는 바꾸지 않는다. 분배 줄은 id·분류를 갖지 않아 그대로 옮긴다
 */
function withNewIds(state: LedgerState, newId: () => string): LedgerState {
  const mapper = () => {
    const ids = new Map<string, string>()
    return (old: string) => {
      let id = ids.get(old)
      if (id === undefined) {
        id = newId()
        ids.set(old, id)
      }
      return id
    }
  }
  const category = mapper()
  const rule = mapper()
  const categories = state.categories.map((c) => ({ ...c, id: category(c.id) }))
  const recurringRules = state.recurringRules.map((r) => ({
    ...r,
    id: rule(r.id),
    values: r.values.map((v) => ({ ...v, categoryId: category(v.categoryId) })),
  }))
  const transactions = state.transactions.map((t) => ({
    ...t,
    id: newId(),
    categoryId: category(t.categoryId),
    recurringRuleId: t.recurringRuleId === null ? null : rule(t.recurringRuleId),
  }))
  const allocations = state.allocations.map((a) => ({
    from: a.from,
    lines: a.lines.map((l) => ({ ...l })),
  }))
  return { version: 1, categories, people: state.people, transactions, recurringRules, allocations }
}

export function createLedger(store: LedgerStore, options: LedgerOptions = {}) {
  const now = options.now ?? (() => new Date())
  const newId = options.newId ?? uuidV4
  const load = () => store.load()
  const save = (state: LedgerState) => store.save(state)

  /**
   * 날짜를 뺀 내용 검증. 거래와 반복 회차가 같이 쓴다.
   * 몫·합계 제외는 입력에 없으면(그 칸이 없는 예전 화면) current의 값을 그대로 쓴다. 새로 만들 때는 공용·합계에 넣음.
   * 합계 제외는 수입이면 늘 false다
   */
  function validateContent(
    state: LedgerState,
    input: RuleContent,
    current: CurrentContent = NEW_VALUES,
  ): ValidContent {
    if (input.type !== 'income' && input.type !== 'expense') {
      throw new LedgerError('수입인지 지출인지 고르세요.')
    }
    if (!isValidAmount(input.amount)) throw new LedgerError('금액을 1원 이상 정수로 입력하세요.')
    const category = state.categories.find((c) => c.id === input.categoryId)
    if (!category || category.type !== input.type) throw new LedgerError('카테고리를 고르세요.')
    return {
      type: input.type,
      amount: input.amount,
      categoryId: input.categoryId,
      paymentMethod: cleanText(input.paymentMethod, PAYMENT_MAX),
      memo: cleanText(input.memo, MEMO_MAX),
      owner: checkOwner(state.people, input.owner, current.owner),
      excludeFromTotal: checkExclude(input.type, input.excludeFromTotal, current.excludeFromTotal),
    }
  }

  /**
   * 거래 입력 검증. 가맹점·몫·합계 제외는 입력에 없으면(undefined) current의 값을 그대로 쓴다.
   * 가맹점은 있으면 다듬는다(빈칸이면 null). 새로 만들 때는 current가 가맹점 없음·공용·합계에 넣음이라 빠지면 그 값이 된다
   */
  function validate(
    state: LedgerState,
    input: TransactionInput,
    current: CurrentValues = NEW_VALUES,
  ): ValidInput {
    const content = validateContent(state, input, current)
    if (!isValidIsoDate(input.date)) throw new LedgerError('날짜를 확인하세요.')
    const merchant =
      input.merchant === undefined ? current.merchant : cleanText(input.merchant, MERCHANT_MAX)
    return { ...content, date: input.date, merchant }
  }

  /** 맞춰 볼 초안 하나 검증. 거래 입력과 같은 문구이고, 가맹점은 거래처럼 다듬는다 */
  function validateDraft(draft: DraftQuery): DraftQuery {
    if (draft.type !== 'income' && draft.type !== 'expense') {
      throw new LedgerError('수입인지 지출인지 고르세요.')
    }
    if (!isValidAmount(draft.amount)) throw new LedgerError('금액을 1원 이상 정수로 입력하세요.')
    if (!isValidIsoDate(draft.date)) throw new LedgerError('날짜를 확인하세요.')
    return {
      type: draft.type,
      amount: draft.amount,
      date: draft.date,
      merchant: cleanText(draft.merchant ?? null, MERCHANT_MAX),
      cancel: draft.cancel === true,
    }
  }

  /** 날짜가 오늘 이하인 회차 중 아직 없는 것을 저장한다. 지운 회차도 '있는 것'으로 본다 */
  function fill(state: LedgerState, today: IsoDate): number {
    const existing = takenOccurrences(state)
    let created = 0
    for (const rule of state.recurringRules) {
      for (const occ of occurrencesBetween(patternOf(rule), rule.anchorDate, today)) {
        if (existing.has(occurrenceKey(rule.id, occ))) continue
        const { from: _from, ...content } = valuesAt(rule, occ)
        const stamp = now().toISOString()
        state.transactions.push({
          ...content,
          date: occ,
          merchant: null,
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
    if (trimmed === '') throw new LedgerError('카테고리 이름을 입력하세요.')
    if ([...trimmed].length > CATEGORY_NAME_MAX) {
      throw new LedgerError(`카테고리 이름은 ${CATEGORY_NAME_MAX}자까지 쓸 수 있어요.`)
    }
    const key = nameKey(trimmed)
    const same = state.categories.find(
      (c) => c.type === type && c.id !== selfId && nameKey(c.name) === key,
    )
    if (same) throw new LedgerError('이미 있는 카테고리예요.', 'conflict')
    return trimmed
  }

  /** 다듬은 사람 이름을 돌려준다. 뺀 사람까지 포함해 이름이 겹치면(자기 자신 제외) 막는다 */
  function validatePersonName(state: LedgerState, name: string, selfId?: string): string {
    const trimmed = name.trim()
    if (trimmed === '') throw new LedgerError('이름을 입력하세요.')
    if ([...trimmed].length > PERSON_NAME_MAX) {
      throw new LedgerError(`이름은 ${PERSON_NAME_MAX}자까지 쓸 수 있어요.`)
    }
    if (RESERVED_NAMES.includes(trimmed)) throw new LedgerError('쓸 수 없는 이름이에요.')
    const same = state.people.find((p) => p.id !== selfId && nameKey(p.name) === nameKey(trimmed))
    if (same) {
      throw new LedgerError(
        same.hiddenMonth === null ? '이미 있는 이름이에요.' : '목록에서 뺀 사람이에요. 아래에서 다시 추가하세요.',
        'conflict',
      )
    }
    return trimmed
  }

  const alive = (state: LedgerState) => state.transactions.filter((t) => t.deletedAt === null)

  /**
   * 저장된 내역에 예정 표시를 붙이는 함수. 날짜가 오늘보다 뒤면 예정이다: 반복 회차든 직접 적은 내역이든,
   * 반복 항목이 지워져 연결만 남은 내역이든 같다. 날짜가 되면 저장 없이 실제 기록이 된다. 월 목록·최근 달 합계·검색이 같이 쓴다
   */
  function markPlanned(today: IsoDate): (t: Transaction) => MonthEntry {
    return (t) => ({ ...t, planned: t.date > today })
  }

  /**
   * id 목록이 가리키는 저장된 내역(휴지통 포함). 같은 id는 한 번으로 본다.
   * 없는 id가 하나라도 있으면 not_found. skipVirtual이면 계산한 예정 회차 id는 저장된 적이 없으니 건너뛴다
   */
  function storedByIds(state: LedgerState, ids: readonly string[], skipVirtual: boolean): Transaction[] {
    const byId = new Map(state.transactions.map((t) => [t.id, t]))
    const found: Transaction[] = []
    for (const id of new Set(ids)) {
      const tx = byId.get(id)
      if (tx) found.push(tx)
      else if (!(skipVirtual && isVirtualEntry({ id }))) {
        throw new LedgerError('없는 내역입니다.', 'not_found')
      }
    }
    return found
  }

  /**
   * 지우는 사람의 예산 줄을 없앤다. moveTo가 있으면 금액을 그 줄에 더한다.
   * 뺀 사람의 줄은 뺀 달까지만 있었으므로, 그 뒤 달의 예산은 늘지 않게 다음 달부터 따로 둔다
   */
  function removePersonLines(state: LedgerState, person: Person, moveTo: Owner | null) {
    const { id, hiddenMonth } = person
    const without = (a: Allocation) => a.lines.filter((l) => l.line !== id).map((l) => ({ ...l }))
    if (moveTo !== null && hiddenMonth !== null) {
      const after = addMonths(hiddenMonth, 1)
      const current = state.allocations.findLast((a) => a.from <= after)
      if (current && current.from < after && current.lines.some((l) => l.line === id && l.amount > 0)) {
        state.allocations.splice(state.allocations.indexOf(current) + 1, 0, { from: after, lines: without(current) })
      }
    }
    state.allocations = state.allocations.map((a) => {
      const amount = a.lines.find((l) => l.line === id)?.amount ?? 0
      const lines = without(a)
      if (moveTo !== null && amount > 0 && (hiddenMonth === null || a.from <= hiddenMonth)) {
        const target = lines.find((l) => l.line === moveTo)
        if (target) target.amount = Math.min(MAX_AMOUNT, target.amount + amount)
        else lines.push({ line: moveTo, amount, daily: false })
      }
      return { from: a.from, lines }
    })
  }

  const nextPersonOrder = (people: readonly Person[]) => Math.max(-1, ...people.map((p) => p.sortOrder)) + 1

  /** 같은 유형 맨 뒤 순서 */
  function nextSortOrder(state: LedgerState, type: TransactionType): number {
    const orders = state.categories.filter((c) => c.type === type).map((c) => c.sortOrder)
    return orders.length > 0 ? Math.max(...orders) + 1 : 0
  }

  /**
   * 반복 항목 만들기 입력을 검증해 새 반복 항목을 만든다(상태에는 넣지 않는다).
   * 몫·합계 제외가 빠지면 current의 값(새 반복은 공용·합계에 넣음, 반복으로 바꾸는 내역은 그 내역의 값)
   */
  function newRule(
    state: LedgerState,
    input: NewRecurringInput,
    today: IsoDate,
    current: CurrentContent = NEW_VALUES,
  ): RecurringRule {
    if (input.frequency !== 'monthly' && input.frequency !== 'yearly') {
      throw new LedgerError('기록 주기를 고르세요.')
    }
    // 가맹점은 반복 항목 내용에 두지 않는다
    const { date: anchorDate, merchant: _merchant, ...content } = validate(state, input.transaction, {
      merchant: null,
      owner: current.owner,
      excludeFromTotal: current.excludeFromTotal,
    })
    const tooOld = firstDateError(anchorDate, today)
    if (tooOld) throw new LedgerError(tooOld)
    const monthEnd = input.monthEnd === true
    if (monthEnd) checkMonthEnd(input.frequency, anchorDate)
    const endMonth = input.endMonth
    if (endMonth !== null) checkEndMonth(input.frequency, anchorDate, endMonth)
    const stamp = now().toISOString()
    return {
      id: newId(),
      frequency: input.frequency,
      anchorDate,
      endMonth,
      monthEnd,
      fixedCost: input.fixedCost === true,
      values: [{ from: anchorDate, ...content }],
      skippedDates: [],
      createdAt: stamp,
      updatedAt: stamp,
    }
  }

  function findRule(state: LedgerState, ruleId: string): RecurringRule {
    const rule = state.recurringRules.find((r) => r.id === ruleId)
    if (!rule) throw new LedgerError('없는 자동 기록입니다.', 'not_found')
    return rule
  }

  function assertOccurrence(rule: RecurringRule, occurrenceDate: IsoDate) {
    if (!isOccurrence(patternOf(rule), occurrenceDate)) throw new LedgerError('자동 기록 회차가 아닙니다.')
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
    content: ValidContent,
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

  /** 옮겨 올 반복 항목 하나. 내용은 이미 확인한 분류(state)로 본다 */
  function checkImportedRule(state: LedgerState, rule: RecurringRule): RecurringRule {
    if (rule.frequency !== 'monthly' && rule.frequency !== 'yearly') {
      throw new LedgerError('기록 주기를 고르세요.')
    }
    if (!isValidIsoDate(rule.anchorDate)) throw new LedgerError('날짜를 확인하세요.')
    // 말일 여부가 생기기 전의 옛 장부에는 값이 없다(= 말일 반복 아님)
    const monthEnd = rule.monthEnd === true
    if (monthEnd) checkMonthEnd(rule.frequency, rule.anchorDate)
    if (rule.endMonth !== null) {
      if (!isValidYearMonth(rule.endMonth)) throw new LedgerError('날짜를 확인하세요.')
      checkEndMonth(rule.frequency, rule.anchorDate, rule.endMonth)
    }
    // 이력은 from 오름차순이고 첫 이력은 시작일부터다(valuesAt이 기대하는 모양, DB 키는 반복 id + from)
    const values: RuleValues[] = []
    for (const v of rule.values) {
      const previous = values[values.length - 1]
      const inOrder = previous ? v.from > previous.from : v.from === rule.anchorDate
      if (!isValidIsoDate(v.from) || !inOrder) throw new LedgerError('자동 기록 이력을 확인하세요.')
      values.push({ from: v.from, ...validateContent(state, v) })
    }
    if (values.length === 0) throw new LedgerError('자동 기록 이력을 확인하세요.')
    return {
      id: rule.id,
      frequency: rule.frequency,
      anchorDate: rule.anchorDate,
      endMonth: rule.endMonth,
      monthEnd,
      fixedCost: rule.fixedCost === true,
      values,
      // 휴지통 비우기는 옛 장부에 없던 기능이다
      skippedDates: [],
      createdAt: checkStamp(rule.createdAt),
      updatedAt: checkStamp(rule.updatedAt),
    }
  }

  /** 지금 사람 목록에, 옛 장부에 쓰인 예전 사람(LEGACY_PEOPLE)이 없으면 더한다 */
  function withLegacyPeople(local: LedgerState, people: readonly Person[]): Person[] {
    const used = new Set<string | undefined>([
      ...local.transactions.map((t) => t.owner),
      ...local.recurringRules.flatMap((r) => r.values.map((v) => v.owner)),
      ...local.allocations.flatMap((a) => a.lines.map((l) => l.line)),
    ])
    const next = [...people]
    for (const { id, name } of LEGACY_PEOPLE) {
      if (!used.has(id) || next.some((p) => p.id === id)) continue
      next.push({ id, name, sortOrder: nextPersonOrder(next), hiddenMonth: null })
    }
    return next
  }

  /**
   * 옮겨 올 장부를 이 코어의 규칙으로 확인하고 다듬는다(id는 그대로).
   * 브라우저 저장소의 장부도 같은 코어가 만들었으므로, 규칙에 맞지 않으면 깨진 기록으로 본다.
   * 반복 id가 가리키는 반복이 없는 내역은 받는다(목록에서 지운 반복의 회차)
   */
  function checkImported(local: LedgerState, people: readonly Person[]): LedgerState {
    const state: LedgerState = {
      version: 1,
      categories: [],
      people: withLegacyPeople(local, people),
      transactions: [],
      recurringRules: [],
      allocations: [],
    }
    const categoryIds = new Set<string>()
    for (const c of local.categories) {
      if (c.type !== 'income' && c.type !== 'expense') {
        throw new LedgerError('수입인지 지출인지 고르세요.')
      }
      if (categoryIds.has(c.id)) throw new LedgerError(DUPLICATE_ID)
      if (!Number.isSafeInteger(c.sortOrder) || Math.abs(c.sortOrder) > MAX_AMOUNT) {
        throw new LedgerError('카테고리 순서를 확인하세요.')
      }
      state.categories.push({
        id: c.id,
        type: c.type,
        name: validateCategoryName(state, c.type, c.name),
        sortOrder: c.sortOrder,
        excludeFromTotal: c.type === 'expense' && c.excludeFromTotal === true,
        // 옛 장부에서 고른 이모지처럼 이름에 없는 글자는 기본 글자(null)로 받는다. 칸이 없던 장부도 같다
        icon: c.icon && categoryLetters(c.name).includes(c.icon) ? c.icon : null,
        color: checkColor(c.color ?? null),
        // 한도가 생기기 전의 장부에는 칸이 없다(= 한도 없음)
        monthlyLimit: checkLimit(c.type, c.monthlyLimit ?? null),
      })
      categoryIds.add(c.id)
    }
    for (const type of ['expense', 'income'] as const) {
      if (!state.categories.some((c) => c.type === type)) {
        throw new LedgerError('카테고리가 하나는 있어야 해요.')
      }
    }

    const ruleIds = new Set<string>()
    for (const rule of local.recurringRules) {
      if (ruleIds.has(rule.id)) throw new LedgerError(DUPLICATE_ID)
      ruleIds.add(rule.id)
      state.recurringRules.push(checkImportedRule(state, rule))
    }

    const occurrences = new Set<string>()
    for (const t of local.transactions) {
      const values = validate(state, t)
      const { recurringRuleId, occurrenceDate } = t
      if (
        (recurringRuleId === null) !== (occurrenceDate === null) ||
        (occurrenceDate !== null && !isValidIsoDate(occurrenceDate))
      ) {
        throw new LedgerError('자동 기록 회차를 확인하세요.')
      }
      if (recurringRuleId !== null && occurrenceDate !== null) {
        // 같은 회차는 한 번만(서버는 유니크 제약)
        const key = occurrenceKey(recurringRuleId, occurrenceDate)
        if (occurrences.has(key)) throw new LedgerError('같은 자동 기록 회차가 두 번 있어요.')
        occurrences.add(key)
      }
      state.transactions.push({
        ...values,
        id: t.id,
        recurringRuleId,
        occurrenceDate,
        createdAt: checkStamp(t.createdAt),
        updatedAt: checkStamp(t.updatedAt),
        deletedAt: t.deletedAt === null ? null : checkStamp(t.deletedAt),
      })
    }

    const months = new Set<YearMonth>()
    const byMonth = [...local.allocations].sort((a, b) => (a.from < b.from ? -1 : a.from > b.from ? 1 : 0))
    for (const a of byMonth) {
      if (!isValidYearMonth(a.from) || months.has(a.from)) {
        throw new LedgerError('예산 달을 확인하세요.')
      }
      months.add(a.from)
      // 옛 장부에 줄이 없는 사람은 0원으로 채운다. 모르는 줄·겹친 줄·빠진 공용·고정·저축·투자 줄은 깨진 기록이다
      const given = new Set(a.lines.map((l) => l.line))
      const known = new Set<string>([...BASE_LINES, ...state.people.map((p) => p.id)])
      if (
        given.size !== a.lines.length ||
        [...given].some((line) => !known.has(line)) ||
        BASE_LINES.some((line) => !given.has(line))
      ) {
        throw new LedgerError(ALLOCATION_LINE_ERROR)
      }
      state.allocations.push({
        from: a.from,
        lines: checkLines(linesInMonth(a.lines, state.people, a.from), allocationLineKeys(state.people, a.from)),
      })
    }
    return state
  }

  /** 오늘 이후의 다음 회차. 없으면 끝난 반복 */
  const nextOf = (rule: RecurringRule, today: IsoDate) => firstOccurrenceAfter(patternOf(rule), today)

  return {
    async listCategories(): Promise<Category[]> {
      return [...(await load()).categories].sort((a, b) => a.sortOrder - b.sortOrder)
    },

    /** 같은 유형 맨 뒤에 새 분류를 붙인다. 아이콘·색은 기본 모양(null), 한도는 없음(null)으로 시작한다 */
    async createCategory(input: NewCategoryInput): Promise<Category> {
      if (input.type !== 'income' && input.type !== 'expense') {
        throw new LedgerError('수입인지 지출인지 고르세요.')
      }
      const state = await load()
      const name = validateCategoryName(state, input.type, input.name)
      const category: Category = {
        id: newId(),
        type: input.type,
        name,
        sortOrder: nextSortOrder(state, input.type),
        excludeFromTotal: input.type === 'expense' && input.excludeFromTotal === true,
        icon: null,
        color: null,
        monthlyLimit: null,
      }
      state.categories.push(category)
      await save(state)
      return category
    },

    /** 이름·합계 제외·아이콘·색·월 한도를 고친다. 아이콘·색은 null이면 기본 모양으로 되돌리고, 한도는 null이면 지운다 */
    async updateCategory(id: string, patch: CategoryPatch): Promise<Category> {
      const state = await load()
      const index = state.categories.findIndex((c) => c.id === id)
      if (index < 0) throw new LedgerError('없는 카테고리입니다.', 'not_found')
      const current = state.categories[index]
      const next: Category = { ...current }
      if (patch.name !== undefined) {
        next.name = validateCategoryName(state, current.type, patch.name, id)
      }
      if (patch.excludeFromTotal !== undefined) {
        next.excludeFromTotal = current.type === 'expense' && patch.excludeFromTotal
      }
      if (patch.icon !== undefined) next.icon = checkIcon(patch.icon, next.name)
      if (patch.color !== undefined) next.color = checkColor(patch.color)
      if (patch.monthlyLimit !== undefined) {
        next.monthlyLimit = checkLimit(current.type, patch.monthlyLimit)
      }
      state.categories[index] = next
      await save(state)
      return next
    },

    /** 사람 목록(뺀 사람 포함) */
    async listPeople(): Promise<Person[]> {
      return [...(await load()).people].sort((a, b) => a.sortOrder - b.sortOrder)
    },

    async createPerson(input: { name: string }): Promise<Person> {
      const state = await load()
      const person: Person = {
        id: newId(),
        name: validatePersonName(state, input.name),
        sortOrder: nextPersonOrder(state.people),
        hiddenMonth: null,
      }
      state.people.push(person)
      await save(state)
      return person
    },

    /**
     * 이름을 바꾸거나, 목록에서 빼거나(hidden: true), 다시 추가한다(hidden: false).
     * 빼도 그 사람 몫의 기록은 그대로다. 앞으로도 그 사람 몫으로 기록할 자동 기록이 있으면 뺄 수 없다
     */
    async updatePerson(id: string, patch: PersonPatch, today: IsoDate): Promise<Person> {
      const state = await load()
      const index = state.people.findIndex((p) => p.id === id)
      if (index < 0) throw new LedgerError('없는 사람입니다.', 'not_found')
      const next: Person = { ...state.people[index] }
      if (patch.name !== undefined) next.name = validatePersonName(state, patch.name, id)
      if (patch.hidden === false) next.hiddenMonth = null
      if (patch.hidden === true && next.hiddenMonth === null) {
        const inUse = state.recurringRules.some((rule) => {
          const from = nextOf(rule, today)
          if (from === null) return false
          return valuesAt(rule, from).owner === id || rule.values.some((v) => v.from > from && v.owner === id)
        })
        if (inUse) {
          throw new LedgerError('이 사람 몫의 자동 기록이 있어요. 자동 기록을 끝내거나 누구 몫을 바꾼 뒤 빼세요.')
        }
        next.hiddenMonth = monthOf(today)
      }
      state.people[index] = next
      await save(state)
      return next
    },

    async personReferences(id: string): Promise<PersonReferences> {
      const state = await load()
      const own = state.transactions.filter((t) => t.owner === id)
      const trashed = own.filter((t) => t.deletedAt !== null).length
      return {
        transactions: own.length - trashed,
        trashed,
        rules: state.recurringRules.filter((r) => r.values.some((v) => v.owner === id)).length,
      }
    },

    /**
     * 사람을 완전히 지운다. 그 사람 몫의 내역(휴지통 포함)·반복 항목 이력이 있으면 moveTo(공용이나 빼지 않은 다른 사람)로
     * 예산과 함께 옮긴 뒤 지운다. 옮긴 내역의 updatedAt은 그대로 둔다(deleteCategory와 같다)
     */
    async deletePerson(id: string, moveTo: Owner | null): Promise<void> {
      const state = await load()
      const person = state.people.find((p) => p.id === id)
      if (!person) throw new LedgerError('없는 사람입니다.', 'not_found')
      if (state.people.length === 1) throw new LedgerError('사람이 한 명은 있어야 해요.')
      const used =
        state.transactions.some((t) => t.owner === id) ||
        state.recurringRules.some((r) => r.values.some((v) => v.owner === id))
      if (used && moveTo === null) throw new LedgerError('누구 몫으로 옮길지 고르세요.')
      if (moveTo !== null) {
        const choices = ownerChoices(state.people)
        if (moveTo === id || !choices.includes(moveTo)) throw new LedgerError('공용이나 다른 사람을 고르세요.')
        for (const t of state.transactions) if (t.owner === id) t.owner = moveTo
        for (const rule of state.recurringRules) {
          for (const v of rule.values) if (v.owner === id) v.owner = moveTo
        }
      }
      removePersonLines(state, person, moveTo)
      state.people = state.people.filter((p) => p.id !== id)
      await save(state)
    },

    async categoryReferences(id: string): Promise<CategoryReferences> {
      const state = await load()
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
      const state = await load()
      const category = state.categories.find((c) => c.id === id)
      if (!category) throw new LedgerError('없는 카테고리입니다.', 'not_found')
      // 모두 지우면 그 유형으로 기록할 수 없으니 마지막 하나는 남긴다
      const others = state.categories.some((c) => c.type === category.type && c.id !== id)
      if (!others) throw new LedgerError('카테고리가 하나는 있어야 해요.')
      const used =
        state.transactions.some((t) => t.categoryId === id) ||
        state.recurringRules.some((r) => r.values.some((v) => v.categoryId === id))
      if (used) {
        if (moveTo === null) throw new LedgerError('옮길 카테고리를 고르세요.')
        const target = state.categories.find((c) => c.id === moveTo)
        if (!target || target.type !== category.type || target.id === id) {
          throw new LedgerError('같은 유형의 다른 카테고리를 고르세요.')
        }
        for (const t of state.transactions) if (t.categoryId === id) t.categoryId = moveTo
        for (const rule of state.recurringRules) {
          for (const v of rule.values) if (v.categoryId === id) v.categoryId = moveTo
        }
      }
      state.categories = state.categories.filter((c) => c.id !== id)
      await save(state)
    },

    /** 그 달의 분배: 그 달이나 그 이전에 마지막으로 저장한 것. 줄은 그 달의 사람에 맞춘다(linesInMonth) */
    async allocationFor(month: YearMonth): Promise<MonthAllocation> {
      const { allocations, people } = await load()
      let found: Allocation | null = null
      for (const a of allocations) if (a.from <= month) found = a
      const allocation = found && { from: found.from, lines: linesInMonth(found.lines, people, month) }
      return { allocation, started: allocations.length > 0 }
    },

    /**
     * 분배를 시작한다: 모든 줄(공용·사람·고정·저축·투자) 0원, 하루 금액 보기는 공용만 켠다.
     * 투자·용돈 지출 분류가 없으면 만든다(보내 둔 돈을 내역에 기록할 분류).
     */
    async startAllocation(today: IsoDate): Promise<Allocation> {
      const state = await load()
      if (state.allocations.length > 0) throw new LedgerError('이미 예산을 시작했어요.', 'conflict')
      const existing = new Set(
        state.categories.filter((c) => c.type === 'expense').map((c) => nameKey(c.name)),
      )
      for (const extra of ALLOCATION_CATEGORIES) {
        if (existing.has(nameKey(extra.name))) continue
        state.categories.push({
          id: newId(),
          type: 'expense',
          name: extra.name,
          sortOrder: nextSortOrder(state, 'expense'),
          excludeFromTotal: extra.excludeFromTotal,
          icon: null,
          color: null,
          monthlyLimit: null,
        })
      }
      const allocation: Allocation = {
        from: monthOf(today),
        lines: allocationLineKeys(state.people, monthOf(today)).map((line) =>
          isOwnerLine(line) ? { line, amount: 0, daily: line === SHARED_OWNER } : { line, amount: 0 },
        ),
      }
      state.allocations.push(allocation)
      await save(state)
      return allocation
    },

    /**
     * 그 달(이번 달이나 앞으로의 달)부터 적용할 분배를 저장한다. 같은 달에 다시 저장하면 덮어쓴다.
     * 다른 달에 저장한 분배는 그대로라, 따로 정해 둔 뒤 달은 바뀌지 않고 따로 정하지 않은 뒤 달만 이 분배를 이어받는다.
     * 지난달은 바꾸지 않는다
     */
    async saveAllocation(month: YearMonth, lines: AllocationLine[], today: IsoDate): Promise<Allocation> {
      if (month < monthOf(today)) throw new LedgerError('지난달 예산은 바꿀 수 없어요.')
      const state = await load()
      const allocation: Allocation = { from: month, lines: checkLines(lines, allocationLineKeys(state.people, month)) }
      // allocationFor가 그 달이나 그 이전의 마지막 분배를 고르므로 달 순서로 둔다
      state.allocations = [...state.allocations.filter((a) => a.from !== month), allocation].sort((a, b) =>
        a.from < b.from ? -1 : a.from > b.from ? 1 : 0,
      )
      await save(state)
      return allocation
    },

    async listRecurringRules(): Promise<RecurringRule[]> {
      return [...(await load()).recurringRules].sort((a, b) =>
        a.createdAt < b.createdAt ? -1 : a.createdAt > b.createdAt ? 1 : 0,
      )
    },

    /** 반복 항목을 만들고, 날짜가 지난 회차는 바로 채운다 */
    async createRecurringRule(input: NewRecurringInput, today: IsoDate): Promise<RecurringRule> {
      const state = await load()
      const rule = newRule(state, input, today)
      state.recurringRules.push(rule)
      fill(state, today)
      await save(state)
      return rule
    },

    /**
     * 이미 적은 일반 내역을 반복으로 바꾼다. 그 내역이 첫 회차가 되고(id·만든 시각 그대로),
     * 날짜가 지난 회차는 바로 채운다. 지금 있는 반복의 회차는 바꿀 수 없다.
     * 반복 항목이 목록에서 지워져 연결만 남은 내역은 일반 내역으로 본다.
     */
    async makeRecurring(
      transactionId: string,
      input: NewRecurringInput,
      today: IsoDate,
    ): Promise<RecurringRule> {
      const state = await load()
      const tx = state.transactions.find((t) => t.id === transactionId)
      if (!tx && !isVirtualEntry({ id: transactionId })) {
        throw new LedgerError('없는 내역입니다.', 'not_found')
      }
      if (!tx || tx.deletedAt !== null) throw new LedgerError('이미 지워진 내역입니다.')
      if (tx.recurringRuleId !== null && state.recurringRules.some((r) => r.id === tx.recurringRuleId)) {
        throw new LedgerError('이미 자동 기록 내역이에요.')
      }
      // 몫·합계 제외가 빠지면(예전 화면) 그 내역의 값을 그대로 반복 내용으로 쓴다
      const rule = newRule(state, input, today, tx)
      const { from: _from, ...content } = rule.values[0]
      // 그 내역의 가맹점은 고치기와 같은 규칙(빠지면 그대로, null이면 지움). 반복 내용에는 들어가지 않는다
      const { merchant } = validate(state, input.transaction, tx)
      Object.assign(tx, content, {
        date: rule.anchorDate,
        merchant,
        recurringRuleId: rule.id,
        occurrenceDate: rule.anchorDate,
        updatedAt: rule.createdAt,
      })
      state.recurringRules.push(rule)
      fill(state, today)
      await save(state)
      return rule
    },

    /**
     * 날짜가 지난 회차를 채운다. 앱을 열 때와 다시 화면에 나타날 때 부른다.
     * 서버가 생기면 이 일은 서버 스케줄러가 맡는다.
     * 불러오기 → 채우기 → 저장 사이에 다른 작업이 끼어들지 않게 하는 건 부르는 쪽 몫이다
     * (화면은 작업을 하나씩 돌리고, 서버는 트랜잭션과 잠금을 쓴다).
     */
    async runRecurring(today: IsoDate): Promise<number> {
      const state = await load()
      const created = fill(state, today)
      if (created > 0) await save(state)
      return created
    },

    /** 그 달의 내역 + 날짜가 오기 전인 반복 회차(예정, 저장하지 않고 계산) */
    async listMonthEntries(month: YearMonth, today: IsoDate): Promise<MonthEntry[]> {
      const state = await load()
      const stored = alive(state)
        .filter((t) => isInMonth(t.date, month))
        .map(markPlanned(today))
      const existing = takenOccurrences(state)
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
            merchant: null,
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

    /**
     * endMonth와 그 앞 달들(모두 count개월)의 달별 수입·지출 합계. 오래된 달부터.
     * 월 요약(summarize)과 같은 규칙이고, 예정 표시는 월 목록과 같다(markPlanned: 날짜가 오늘보다 뒤면 예정).
     * 저장된 내역만 세고 예정은 빼므로, 앞으로의 달은 0이다
     */
    async monthTotals(endMonth: YearMonth, count: number, today: IsoDate): Promise<MonthTotals[]> {
      const state = await load()
      const categories = new Map(state.categories.map((c) => [c.id, c]))
      const planned = markPlanned(today)
      const months = Array.from({ length: count }, (_, i) => addMonths(endMonth, i - count + 1))
      const byMonth = new Map<YearMonth, Transaction[]>(months.map((m) => [m, []]))
      for (const t of alive(state)) {
        const list = byMonth.get(monthOf(t.date))
        if (list && !planned(t).planned) list.push(t)
      }
      return months.map((month) => {
        const { income, expense, excludedExpense } = summarize(byMonth.get(month)!, categories)
        return { month, income, expense, excludedExpense }
      })
    },

    /**
     * 모든 달의 살아 있는 저장 내역 중 가맹점·메모·결제수단·분류 이름에 검색어가 들어 있는 것(대소문자·앞뒤 공백 무시).
     * 검색어가 숫자(쉼표 허용)면 금액이 같은 내역도 찾는다. 거래일이 늦은 순서, 같은 날은 나중에 적은 것이 위.
     * 예정 표시는 월 목록과 같은 규칙이고, 계산한 예정 회차(저장 안 된 것)는 찾지 않는다.
     * 최대 200건과 맞는 내역 전체 수를 준다. 검색어는 앞뒤 공백을 뺀 1~50자다
     */
    async searchEntries(query: string, today: IsoDate): Promise<SearchResult> {
      const trimmed = typeof query === 'string' ? query.trim() : ''
      const error = searchQueryError(trimmed)
      if (error) throw new LedgerError(error)
      const state = await load()
      const names = new Map(state.categories.map((c) => [c.id, c.name]))
      const matches = searchMatcher(trimmed, (id) => names.get(id))
      const found = alive(state)
        .filter(matches)
        .sort(
          (a, b) =>
            (a.date < b.date ? 1 : a.date > b.date ? -1 : 0) ||
            (a.createdAt < b.createdAt ? 1 : a.createdAt > b.createdAt ? -1 : 0),
        )
      return {
        items: found.slice(0, SEARCH_LIMIT).map(markPlanned(today)),
        total: found.length,
      }
    },

    /** '이 내역만 저장': 그 회차 하나만 바꾼다. 예정 회차면 고친 값으로 미리 저장해 둔다 */
    async saveOccurrence(
      ruleId: string,
      occurrenceDate: IsoDate,
      input: TransactionInput,
    ): Promise<Transaction> {
      const state = await load()
      const rule = findRule(state, ruleId)
      const stored = alive(state).find(
        (t) => t.recurringRuleId === ruleId && t.occurrenceDate === occurrenceDate,
      )
      // 이미 저장된 회차는 반복이 끝난 뒤(종료 밖)에도 그 내역만은 고칠 수 있다
      if (!stored) {
        assertOccurrence(rule, occurrenceDate)
        // 휴지통에 간 회차는 되살리지 않는다. 새로 만들면 같은 회차가 둘이 된다(서버는 유니크 제약에 걸린다)
        if (takenOccurrences(state).has(occurrenceKey(ruleId, occurrenceDate))) throw new LedgerError('이미 지워진 내역입니다.')
      }
      // 가맹점·몫·합계 제외가 빠지면 저장된 회차는 그 값, 예정 회차는 가맹점 없음·그 회차의 반복 내용(valuesAt) 값
      const ruleValues = valuesAt(rule, occurrenceDate)
      const values = validate(
        state,
        input,
        stored ?? { merchant: null, owner: ruleValues.owner, excludeFromTotal: ruleValues.excludeFromTotal },
      )
      const stamp = now().toISOString()
      if (stored) {
        Object.assign(stored, values, { updatedAt: stamp })
        await save(state)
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
      await save(state)
      return tx
    },

    /** '이후 내역도 모두 바꾸기' */
    async updateFromOccurrence(
      ruleId: string,
      occurrenceDate: IsoDate,
      content: RuleContent,
    ): Promise<RecurringRule> {
      const state = await load()
      const rule = findRule(state, ruleId)
      assertOccurrence(rule, occurrenceDate)
      // 몫·합계 제외가 빠지면(예전 화면) 그 회차에 쓰던 값을 그대로 둔다
      const valid = validateContent(state, content, valuesAt(rule, occurrenceDate))
      applyFrom(state, rule, occurrenceDate, valid)
      await save(state)
      return rule
    },

    async previewDeleteFrom(
      ruleId: string,
      occurrenceDate: IsoDate,
      today: IsoDate,
    ): Promise<DeletePreview> {
      const state = await load()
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

    /**
     * '이 회차만 건너뛰기': 그 회차 하나만 휴지통으로 보내고 반복은 그대로 이어 간다(반복 항목은 바꾸지 않는다).
     * 저장되어 살아 있는 회차는 휴지통으로 보낸다(반복이 끝난 뒤로 남은 저장 회차도 된다).
     * 저장된 적 없는 회차(예정)는 그 회차 내용으로 내역을 만들되 처음부터 휴지통에 넣는다.
     * 휴지통 회차는 다시 만들지 않으므로 그 회차는 건너뛴 것이 되고, 휴지통에서 되살리면 다시 생긴다.
     * 이미 휴지통이면 그 내역을 그대로 돌려준다(두 기기가 같이 눌러도 오류가 아니게)
     */
    async skipOccurrence(ruleId: string, occurrenceDate: IsoDate): Promise<Transaction> {
      const state = await load()
      const rule = findRule(state, ruleId)
      // 같은 회차는 하나뿐이다(유니크 제약). 휴지통에 있는 것도 찾는다
      const stored = state.transactions.find(
        (t) => t.recurringRuleId === ruleId && t.occurrenceDate === occurrenceDate,
      )
      if (stored) {
        if (stored.deletedAt === null) {
          stored.deletedAt = now().toISOString()
          await save(state)
        }
        return stored
      }
      assertOccurrence(rule, occurrenceDate)
      if (rule.skippedDates.includes(occurrenceDate)) throw new LedgerError('이미 지워진 내역입니다.')
      const { from: _from, ...content } = valuesAt(rule, occurrenceDate)
      const stamp = now().toISOString()
      const tx: Transaction = {
        ...content,
        date: occurrenceDate,
        merchant: null,
        id: newId(),
        recurringRuleId: ruleId,
        occurrenceDate,
        createdAt: stamp,
        updatedAt: stamp,
        deletedAt: stamp,
      }
      state.transactions.push(tx)
      await save(state)
      return tx
    },

    /** 그 회차부터 이후를 모두 지우고 반복을 끝낸다 */
    async deleteFromOccurrence(ruleId: string, occurrenceDate: IsoDate): Promise<void> {
      const state = await load()
      const rule = findRule(state, ruleId)
      assertOccurrence(rule, occurrenceDate)
      cutFrom(state, rule, occurrenceDate)
      await save(state)
    },

    /**
     * 반복 항목 화면에서 고치기. content가 있으면 다음 회차부터 '이후 모두'와 같다.
     * 종료는 다음 회차의 달보다 이를 수 없다(이미 기록된 내역이 잘리지 않게).
     * fixedCost가 빠지면 그대로 두고, 바꾸면 지난 회차에도 적용된다.
     */
    async updateRule(
      ruleId: string,
      change: { content: RuleContent | null; endMonth: YearMonth | null; fixedCost?: boolean },
      today: IsoDate,
    ): Promise<RecurringRule> {
      const state = await load()
      const rule = findRule(state, ruleId)
      const next = nextOf(rule, today)
      if (next === null) throw new LedgerError('이미 끝난 자동 기록이에요.')
      const { endMonth } = change
      if (endMonth !== null) {
        if (endMonth < monthOf(next)) {
          throw new LedgerError('종료는 다음 회차가 있는 달보다 이를 수 없어요.')
        }
        if (rule.frequency === 'yearly' && endMonth.slice(5) !== rule.anchorDate.slice(5, 7)) {
          throw new LedgerError('매년 자동 기록의 종료는 연도로 고르세요.')
        }
      }
      if (change.content) {
        // 몫·합계 제외가 빠지면(예전 화면) 다음 회차에 쓰던 값을 그대로 둔다
        const valid = validateContent(state, change.content, valuesAt(rule, next))
        applyFrom(state, rule, next, valid, today)
      }
      const previousEnd = rule.endMonth
      rule.endMonth = endMonth
      if (change.fixedCost !== undefined) rule.fixedCost = change.fixedCost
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
        const reopened = (date: IsoDate) =>
          monthOf(date) > previousEnd && (endMonth === null || monthOf(date) <= endMonth)
        state.transactions = state.transactions.filter(
          (t) =>
            !(
              t.recurringRuleId === rule.id &&
              t.deletedAt !== null &&
              t.occurrenceDate !== null &&
              reopened(t.occurrenceDate)
            ),
        )
        rule.skippedDates = rule.skippedDates.filter((d) => !reopened(d))
      }
      await save(state)
      return rule
    },

    /** '자동 기록 끝내기': 다음 회차부터 지운다. 이미 기록된 내역은 남는다 */
    async endRule(ruleId: string, today: IsoDate): Promise<void> {
      const state = await load()
      const rule = findRule(state, ruleId)
      const next = nextOf(rule, today)
      if (next === null) throw new LedgerError('이미 끝난 자동 기록이에요.')
      cutFrom(state, rule, next, today)
      await save(state)
    },

    /**
     * 반복 내역에서 '자동 기록 끄기': 그 회차까지 남기고 반복을 끝낸다.
     * 그 회차와 오늘 중 늦은 날 다음 회차부터 지운다. 이미 기록된 내역은 남는다(endRule과 같은 방식)
     */
    async endRuleAfter(ruleId: string, occurrenceDate: IsoDate, today: IsoDate): Promise<void> {
      const state = await load()
      const rule = findRule(state, ruleId)
      const stored = alive(state).some(
        (t) => t.recurringRuleId === ruleId && t.occurrenceDate === occurrenceDate,
      )
      if (!stored) assertOccurrence(rule, occurrenceDate)
      const next = firstOccurrenceAfter(
        patternOf(rule),
        occurrenceDate > today ? occurrenceDate : today,
      )
      if (next === null) throw new LedgerError('이미 끝난 자동 기록이에요.')
      cutFrom(state, rule, next, today)
      await save(state)
    },

    /** 끝난 반복을 목록에서 지운다. 이미 기록된 내역은 그대로 둔다 */
    async removeRule(ruleId: string, today: IsoDate): Promise<void> {
      const state = await load()
      const rule = findRule(state, ruleId)
      if (nextOf(rule, today) !== null) {
        throw new LedgerError('진행 중인 자동 기록은 자동 기록 끝내기로 끝내세요.')
      }
      state.recurringRules = state.recurringRules.filter((r) => r.id !== ruleId)
      await save(state)
    },

    async listTransactions(month: YearMonth): Promise<Transaction[]> {
      return alive(await load()).filter((t) => isInMonth(t.date, month))
    },

    /** 분류별 사용 횟수. 입력 화면에서 자주 쓴 분류를 앞에 둘 때 쓴다 */
    async categoryUsage(): Promise<Record<string, number>> {
      const usage: Record<string, number> = {}
      for (const t of alive(await load())) usage[t.categoryId] = (usage[t.categoryId] ?? 0) + 1
      return usage
    },

    /** 지금까지 쓴 결제수단 라벨. 최근에 쓴 것부터 */
    async paymentMethods(): Promise<string[]> {
      const seen = new Set<string>()
      const recent = [...alive(await load())].sort((a, b) =>
        a.updatedAt < b.updatedAt ? 1 : a.updatedAt > b.updatedAt ? -1 : 0,
      )
      for (const t of recent) if (t.paymentMethod) seen.add(t.paymentMethod)
      return [...seen]
    },

    /**
     * 새 내역을 만든다. id를 넘기면(화면이 정한 uuid) 그 id로 만든다.
     * 그 id의 내역이 이미 있으면(휴지통 포함) 아무것도 바꾸지 않고 그 내역을 그대로 돌려준다:
     * 보냈는데 응답만 못 받은 내역을 다시 보내도 하나만 생긴다(오프라인 입력의 보낼 줄).
     * 입력보다 먼저 보므로, 그 사이 분류가 지워졌어도 이미 만든 내역이면 그대로 돌려준다.
     * id 모양이 틀리면 invalid. DB가 uuid를 소문자로 돌려주므로 소문자로 맞춰 견준다
     */
    async createTransaction(input: TransactionInput, id?: string): Promise<Transaction> {
      if (id !== undefined && !UUID_PATTERN.test(id)) throw new LedgerError(TRANSACTION_ID_ERROR)
      const wanted = id?.toLowerCase()
      const state = await load()
      const existing = wanted === undefined ? undefined : state.transactions.find((t) => t.id === wanted)
      if (existing) return existing
      const stamp = now().toISOString()
      const tx: Transaction = {
        ...validate(state, input),
        id: wanted ?? newId(),
        recurringRuleId: null,
        occurrenceDate: null,
        createdAt: stamp,
        updatedAt: stamp,
        deletedAt: null,
      }
      state.transactions.push(tx)
      await save(state)
      return tx
    },

    /**
     * 내용을 고친다. 없는 내역은 not_found, 휴지통에 간 내역(과 계산한 예정 내역)은 고칠 수 없다.
     * 가맹점이 빠진 입력(가맹점 칸이 없는 화면)은 가맹점을 그대로 두고, null이면 지운다.
     * 몫·합계 제외가 빠진 입력(그 칸이 없는 예전 화면)도 그 값을 그대로 둔다
     */
    async updateTransaction(id: string, input: TransactionInput): Promise<Transaction> {
      const state = await load()
      const index = state.transactions.findIndex((t) => t.id === id)
      if (index < 0 && !isVirtualEntry({ id })) throw new LedgerError('없는 내역입니다.', 'not_found')
      if (index < 0 || state.transactions[index].deletedAt !== null) {
        throw new LedgerError('이미 지워진 내역입니다.')
      }
      const current = state.transactions[index]
      const tx: Transaction = {
        ...current,
        ...validate(state, input, current),
        updatedAt: now().toISOString(),
      }
      state.transactions[index] = tx
      await save(state)
      return tx
    },

    /**
     * 휴지통으로 보낸다(deletedAt 기록). 실제 삭제는 emptyTrash가 한다. 없는 내역은 not_found.
     * 이미 휴지통이면 아무 일 없이 끝난다(두 기기가 같이 지워도 오류가 아니게).
     * 계산한 예정 내역은 저장된 적이 없어 지울 것이 없으므로 그대로 끝난다
     */
    async deleteTransaction(id: string): Promise<void> {
      const state = await load()
      const tx = state.transactions.find((t) => t.id === id)
      if (!tx) {
        if (isVirtualEntry({ id })) return
        throw new LedgerError('없는 내역입니다.', 'not_found')
      }
      if (tx.deletedAt !== null) return
      tx.deletedAt = now().toISOString()
      await save(state)
    },

    /**
     * 휴지통: 지운 내역(반복 회차 포함). 지운 시각이 늦은 순서이고,
     * 같은 시각(한 번에 지운 것)이면 거래일이 늦은 것부터
     */
    async listTrash(): Promise<Transaction[]> {
      const trashed = (await load()).transactions.filter((t) => t.deletedAt !== null)
      return trashed.sort(
        (a, b) =>
          Date.parse(b.deletedAt!) - Date.parse(a.deletedAt!) ||
          (a.date < b.date ? 1 : a.date > b.date ? -1 : 0),
      )
    },

    /**
     * 휴지통 비우기: 휴지통의 내역을 모두 실제로 지운다. 되돌릴 수 없다.
     * 지금 있는 반복 항목의 회차는 날짜를 반복 항목에 남겨(skippedDates) 다시 만들지 않는다
     */
    async emptyTrash(): Promise<void> {
      const state = await load()
      const trashed = state.transactions.filter((t) => t.deletedAt !== null)
      if (trashed.length === 0) return
      const rules = new Map(state.recurringRules.map((r) => [r.id, r]))
      for (const { recurringRuleId, occurrenceDate } of trashed) {
        const rule = recurringRuleId === null ? undefined : rules.get(recurringRuleId)
        if (rule && occurrenceDate !== null) rule.skippedDates = [...rule.skippedDates, occurrenceDate].sort()
      }
      state.transactions = state.transactions.filter((t) => t.deletedAt === null)
      await save(state)
    },

    /**
     * 여러 건을 한 번에 휴지통으로 보낸다(같은 시각). 없는 id가 하나라도 있으면 아무것도 바꾸지 않고 not_found.
     * 이미 휴지통인 내역은 그대로 두고, 계산한 예정 회차 id는 건너뛴다(deleteTransaction과 같다).
     * 저장된 반복 회차는 그 회차만 휴지통으로 가고 반복은 계속된다. 휴지통 회차는 다시 채우지 않으므로 건너뛴 회차가 된다
     */
    async deleteTransactions(ids: readonly string[]): Promise<void> {
      const state = await load()
      const targets = storedByIds(state, ids, true).filter((t) => t.deletedAt === null)
      if (targets.length === 0) return
      const stamp = now().toISOString()
      for (const t of targets) t.deletedAt = stamp
      await save(state)
    },

    /**
     * 휴지통에서 되살린다(deletedAt을 비운다. 내용과 수정 시각은 지우기 전 그대로).
     * 없는 id(계산한 예정 회차 id 포함)가 하나라도 있으면 아무것도 바꾸지 않고 not_found.
     * 이미 살아 있는 내역은 그대로 둔다(두 기기가 같이 되살려도 오류가 아니게).
     * 같은 회차는 휴지통에 있어도 다시 만들지 않으므로, 반복 회차를 되살려도 회차가 겹치지 않는다
     */
    async restoreTransactions(ids: readonly string[]): Promise<void> {
      const state = await load()
      const targets = storedByIds(state, ids, false).filter((t) => t.deletedAt !== null)
      if (targets.length === 0) return
      for (const t of targets) t.deletedAt = null
      await save(state)
    },

    /**
     * 붙여넣기 초안 맞춰 보기(읽기만 한다). 초안마다 순서대로:
     * - suggestedCategoryId: 같은 가맹점(앞뒤·여러 칸 공백, 대소문자 무시)·같은 유형의 살아 있는 내역 중
     *   가장 최근(거래일, 같으면 적은 시각) 것의 분류. 가맹점이 없으면 null
     * - duplicates: 같은 날짜·금액·유형·가맹점의 살아 있는 내역(가맹점이 없으면 가맹점이 없는 내역과 견준다).
     *   취소 문자면 보지 않는다
     * - original: 취소 문자면 같은 가맹점 지출 중 거래일이 취소일과 그 전 31일 사이인 것에서
     *   금액이 같은 가장 최근 것(휴지통 제안), 없으면 금액이 더 큰 가장 최근 것(줄이기 제안). 가맹점이 없으면 null
     */
    async lookupDrafts(items: readonly DraftQuery[]): Promise<DraftLookup[]> {
      if (items.length === 0) throw new LedgerError('맞춰 볼 내역이 없어요.')
      if (items.length > DRAFTS_MAX) throw new LedgerError(TOO_MANY_DRAFTS)
      const drafts = items.map(validateDraft)
      const live = alive(await load()).sort(latestFirst)
      return drafts.map((draft) => {
        const key = merchantKey(draft.merchant)
        const same = live.filter((t) => merchantKey(t.merchant) === key)
        const suggested = key === null ? undefined : same.find((t) => t.type === draft.type)
        const duplicates = draft.cancel
          ? []
          : same.filter((t) => t.type === draft.type && t.date === draft.date && t.amount === draft.amount)
        let original: DraftLookup['original'] = null
        if (draft.cancel && key !== null) {
          const from = addDays(draft.date, -CANCEL_LOOKBACK_DAYS)
          const candidates = same.filter((t) => t.type === 'expense' && t.date <= draft.date && t.date >= from)
          const exact = candidates.find((t) => t.amount === draft.amount)
          const bigger = candidates.find((t) => t.amount > draft.amount)
          if (exact) original = { action: 'trash', transaction: exact }
          else if (bigger) {
            original = { action: 'reduce', transaction: bigger, newAmount: bigger.amount - draft.amount }
          }
        }
        return { suggestedCategoryId: suggested?.categoryId ?? null, duplicates, original }
      })
    },

    /**
     * 붙여넣기 초안을 한 번에 저장한다: 새 내역 만들기, 원래 내역 휴지통, 원래 내역 금액 줄이기(같은 시각).
     * 하나라도 틀리면 아무것도 바꾸지 않는다. 만든 내역을 만든 순서로 돌려준다.
     * 휴지통은 deleteTransactions처럼 이미 휴지통이면 그대로 둔다(두 기기가 같은 취소 문자를 붙여넣어도).
     * 줄이기는 줄인 뒤 금액(newAmount)을 받는다: 같은 금액이면 그대로, 지금 금액보다 크면 그 사이 바뀐 것이라 막는다.
     * 같은 내역을 두 번(휴지통과 줄이기, 줄이기 두 번) 고를 수 없다
     */
    async applyDrafts(input: DraftsApply): Promise<Transaction[]> {
      const { create, trash, reduce } = input
      if (create.length + trash.length + reduce.length === 0) {
        throw new LedgerError('저장할 내역을 고르세요.')
      }
      if ([create, trash, reduce].some((list) => list.length > DRAFTS_MAX)) {
        throw new LedgerError(TOO_MANY_DRAFTS)
      }
      const state = await load()
      const values = create.map((c) => validate(state, c))
      const trashed = storedByIds(state, trash, false)
      const picked = new Set(trashed.map((t) => t.id))
      const byId = new Map(state.transactions.map((t) => [t.id, t]))
      const reduced = reduce.map(({ id, newAmount }) => {
        const tx = byId.get(id)
        if (!tx) throw new LedgerError('없는 내역입니다.', 'not_found')
        if (picked.has(id)) throw new LedgerError('같은 내역을 두 번 고를 수 없어요.')
        picked.add(id)
        if (tx.deletedAt !== null) throw new LedgerError('이미 지워진 내역입니다.')
        if (!isValidAmount(newAmount)) throw new LedgerError('금액을 1원 이상 정수로 입력하세요.')
        if (newAmount > tx.amount) throw new LedgerError('원래 내역이 바뀌었어요. 다시 해석해 주세요.')
        return { tx, newAmount }
      })
      const stamp = now().toISOString()
      const created: Transaction[] = values.map((v) => ({
        ...v,
        id: newId(),
        recurringRuleId: null,
        occurrenceDate: null,
        createdAt: stamp,
        updatedAt: stamp,
        deletedAt: null,
      }))
      state.transactions.push(...created)
      for (const t of trashed) if (t.deletedAt === null) t.deletedAt = stamp
      for (const { tx, newAmount } of reduced) {
        if (tx.amount === newAmount) continue
        tx.amount = newAmount
        tx.updatedAt = stamp
      }
      await save(state)
      return created
    },

    /**
     * 옛 기록 가져오기: 브라우저 저장소에 있던 장부를 빈 장부에 통째로 넣는다(분류까지 바꾼다).
     * 내역(휴지통 포함)·반복·분배가 하나라도 있으면 conflict. 분류만 있으면 빈 장부로 본다(합치기는 하지 않는다).
     * 옛 장부는 이 코어의 규칙으로 확인해, 맞지 않으면 아무것도 바꾸지 않고 invalid.
     * 모든 id를 새로 만들고 서로의 참조를 새 id로 잇는다. 브라우저의 기본 분류 id는 'expense-1' 같은 모양이라
     * 서버 uuid 칸에 그대로 넣을 수 없다. 작성·수정·삭제 시각은 그대로 둔다
     */
    async importState(local: LedgerState): Promise<ImportCounts> {
      const state = await load()
      if (
        state.transactions.length > 0 ||
        state.recurringRules.length > 0 ||
        state.allocations.length > 0
      ) {
        throw new LedgerError(IMPORT_CONFLICT, 'conflict')
      }
      let checked: LedgerState
      try {
        checked = checkImported(local, state.people)
      } catch (error) {
        // 깨진 옛 장부는 모두 invalid다. 분류 이름이 겹치는 것(코어에선 conflict)도 서버와 부딪힌 게 아니라 옛 장부 문제다
        if (error instanceof LedgerError) throw new LedgerError(`${IMPORT_BROKEN} ${error.message}`)
        throw error
      }
      const next = withNewIds(checked, newId)
      await save(next)
      return {
        categories: next.categories.length,
        transactions: next.transactions.length,
        recurringRules: next.recurringRules.length,
        allocations: next.allocations.length,
      }
    },
  }
}

export type Ledger = ReturnType<typeof createLedger>
