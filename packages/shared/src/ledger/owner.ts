import type { YearMonth } from './date.js'
import { isExcluded, type CategoryMap } from './ledger.js'
import type { Person, RecurringRule, Transaction } from './types.js'

// 누구 몫. 공용('shared')이거나 사람 목록(people)의 사람 id다. 누가 적었는지(작성자)가 아니라 누구 몫으로 쓴 돈인지다.
// 사람은 화면의 '사람'에서 더하고 이름을 바꾼다. 목록에서 빼면(hiddenMonth) 지난 기록의 이름이 남고, 완전히 지우면 기록을 다른 몫으로 옮긴다.
// zod를 끌어오지 않는 곳에 두어 화면 번들이 가볍다

/** 공용('shared') 또는 사람 id */
export type Owner = string

/** 함께 쓴 돈의 몫. 사람 목록과 상관없이 늘 있다 */
export const SHARED_OWNER = 'shared'
export const SHARED_LABEL = '공용'

/** 고르지 않았을 때(새 내역에 빠졌을 때, 옛 기록·이미 있던 내역)의 몫 */
export const DEFAULT_OWNER: Owner = SHARED_OWNER

/** 새 장부의 사람 목록 */
export const DEFAULT_PEOPLE: readonly Person[] = [{ id: 'me', name: '나', sortOrder: 0, hiddenMonth: null }]

/** 사람 목록이 생기기 전의 옛 기록에 있을 수 있는 사람. 옛 기록을 가져올 때 쓰인 사람만 목록에 더한다 */
export const LEGACY_PEOPLE: readonly Pick<Person, 'id' | 'name'>[] = [
  { id: 'jinwoo', name: '진우' },
  { id: 'iseo', name: '이서' },
]

/** 목록 밖의 몫. 장부 코어와 요청 검증이 같은 문구를 쓴다 */
export const OWNER_ERROR = '누구 몫인지 고르세요.'

/** 목록에서 빼지 않은 사람 */
export const activePeople = (people: readonly Person[]): Person[] =>
  people.filter((p) => p.hiddenMonth === null)

/** 그 달 예산에 줄이 있는 사람. 뺀 사람은 뺀 달까지만 있다 */
export const peopleInMonth = (people: readonly Person[], month: YearMonth): Person[] =>
  people.filter((p) => p.hiddenMonth === null || month <= p.hiddenMonth)

/** 몫의 이름표. 목록을 아직 못 받았거나 없는 사람이면 빈 글자 */
export function ownerLabel(owner: Owner, people: readonly Person[]): string {
  if (owner === SHARED_OWNER) return SHARED_LABEL
  return people.find((p) => p.id === owner)?.name ?? ''
}

/** 새로 고를 수 있는 몫: 공용, 빼지 않은 사람. keep은 이미 고른 몫이라 뺀 사람이어도 남긴다 */
export function ownerChoices(people: readonly Person[], keep: Owner | null = null): Owner[] {
  return [SHARED_OWNER, ...people.filter((p) => p.hiddenMonth === null || p.id === keep).map((p) => p.id)]
}

/** 고정비로 표시한(fixedCost) 지금 있는 반복 항목 id. isFixedCost·lineForEntry·fixedVariable에 넘긴다 */
export function fixedCostRuleIds(
  rules: Iterable<Pick<RecurringRule, 'id' | 'fixedCost'>>,
): ReadonlySet<string> {
  const ids = new Set<string>()
  for (const r of rules) if (r.fixedCost) ids.add(r.id)
  return ids
}

/**
 * 고정 지출의 기준: 공용 몫이고 고정비로 표시한 반복 항목(fixedRuleIds)의 회차인지. 몫이 없는 내역은 공용으로 본다.
 * 표시하지 않은 반복(할부 등), 개인 몫 반복, 반복 항목이 지워져 연결만 남은 내역은 고정이 아니다.
 * 분배의 고정 줄(lineForEntry)과 통계의 고정 지출(fixedVariable)이 같이 쓴다. 합계 제외는 부르는 쪽이 먼저 거른다
 */
export function isFixedCost(
  entry: Pick<Transaction, 'owner' | 'recurringRuleId'>,
  fixedRuleIds: ReadonlySet<string>,
): boolean {
  return (
    (entry.owner ?? DEFAULT_OWNER) === SHARED_OWNER &&
    entry.recurringRuleId !== null &&
    fixedRuleIds.has(entry.recurringRuleId)
  )
}

/**
 * 분배 줄: 몫(공용·사람 id), 고정('fixed'), 저축·투자('saving').
 * 몫 줄은 그 몫의 지출을, 고정 줄은 고정비로 표시한 공용 몫 반복 지출을, 저축·투자 줄은 합계 제외 분류의 지출을 센다
 * (allocation.ts의 lineForEntry)
 */
export type AllocationLineKey = Owner | 'fixed' | 'saving'

/** 사람과 상관없이 늘 있는 줄 */
export const BASE_LINES = [SHARED_OWNER, 'fixed', 'saving'] as const

/** 몫 줄(공용·사람)인지. 하루 금액 보기와 예산 알림은 몫 줄에만 있다 */
export const isOwnerLine = (line: AllocationLineKey) => line !== 'fixed' && line !== 'saving'

/** 그 달 분배의 줄. 화면에 보이는 순서이기도 하다: 공용, 사람, 고정, 저축·투자 */
export const allocationLineKeys = (people: readonly Person[], month: YearMonth): AllocationLineKey[] => [
  SHARED_OWNER,
  ...peopleInMonth(people, month).map((p) => p.id),
  'fixed',
  'saving',
]

/** 분배 줄의 이름표 */
export function allocationLineLabel(line: AllocationLineKey, people: readonly Person[]): string {
  if (line === 'fixed') return '고정비'
  if (line === 'saving') return '저축·투자'
  return ownerLabel(line, people)
}

/** 분배 줄이 그 달의 줄과 다를 때. 장부 코어와 요청 검증이 같은 문구를 쓴다 */
export const ALLOCATION_LINE_ERROR = '예산 줄을 확인하세요.'

/**
 * 몫별 지출 합계(지출이 있는 몫만). 월 요약 지출(summarize)과 같은 규칙이다: 지출 중 합계 제외 분류는 뺀다.
 * 예정·휴지통 내역은 부르는 쪽이 빼고 넘긴다(월 요약과 같은 목록을 넘긴다). 몫이 없는 내역은 공용으로 센다
 */
export function expenseByOwner(
  txs: readonly Pick<Transaction, 'type' | 'categoryId' | 'excludeFromTotal' | 'amount' | 'owner'>[],
  categories: CategoryMap,
): Map<Owner, number> {
  const sums = new Map<Owner, number>()
  for (const tx of txs) {
    if (tx.type !== 'expense' || isExcluded(tx, categories)) continue
    const owner = tx.owner ?? DEFAULT_OWNER
    sums.set(owner, (sums.get(owner) ?? 0) + tx.amount)
  }
  return sums
}
