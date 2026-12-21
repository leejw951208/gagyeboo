import {
  summarize,
  type Category,
  type CategoryMap,
  type MonthEntry,
  type Owner,
  type TransactionType,
} from '@gagyeboo/shared/ledger'
import { fromLiveRule } from './occurrence'
import { countsInTotals } from './pending'

// 내역 칸의 필터: 이번에 보는 달 안에서(이미 받은 그 달 내역을) 유형·분류·결제수단·반복·사람(누구 몫)으로 거른다.
// 목록과 달력이 같이 쓰고, 왼쪽 월 요약·분배·분류별 지출은 거르지 않는다.
// 달을 바꿔도 그대로 두고, 저장하지 않는다(앱을 다시 열면 풀린다). 휴지통은 왼쪽 '휴지통'이 맡는다

/** 결제수단 조건: 모두, 결제수단을 적지 않은 내역만, 그 라벨만 */
export type PaymentFilter = { kind: 'all' } | { kind: 'none' } | { kind: 'label'; label: string }

/**
 * 반복 조건: 모두, 지금 있는 반복 항목에서 나온 내역만(반복만, 예정 회차 포함), 그 내역을 뺀 나머지(반복 제외).
 * 반복 항목이 지워져 연결만 남은 내역은 일반 내역으로 본다
 */
export type RecurringFilter = 'all' | 'only' | 'exclude'

export interface EntryFilter {
  /** null이면 전체(지출·수입 모두) */
  type: TransactionType | null
  /** null이면 모든 분류 */
  categoryId: string | null
  payment: PaymentFilter
  recurring: RecurringFilter
  /** 그 몫(진우·이서·공용)만. null이면 전체 */
  owner: Owner | null
}

/** 아무것도 거르지 않는 필터. 앱을 열면 이것으로 시작한다 */
export const NO_FILTER: EntryFilter = {
  type: null,
  categoryId: null,
  payment: { kind: 'all' },
  recurring: 'all',
  owner: null,
}

/** 무엇이든 하나라도 걸려 있는지(필터 버튼의 점, 목록 위 요약 줄) */
export function isFiltering(filter: EntryFilter): boolean {
  return (
    filter.type !== null ||
    filter.categoryId !== null ||
    filter.payment.kind !== 'all' ||
    filter.recurring !== 'all' ||
    filter.owner !== null
  )
}

function matches(entry: MonthEntry, filter: EntryFilter, ruleIds: ReadonlySet<string>): boolean {
  if (filter.type !== null && entry.type !== filter.type) return false
  if (filter.categoryId !== null && entry.categoryId !== filter.categoryId) return false
  if (filter.payment.kind === 'none' && entry.paymentMethod !== null) return false
  if (filter.payment.kind === 'label' && entry.paymentMethod !== filter.payment.label) return false
  if (filter.recurring !== 'all' && fromLiveRule(entry, ruleIds) !== (filter.recurring === 'only')) return false
  if (filter.owner !== null && entry.owner !== filter.owner) return false
  return true
}

/** 조건에 맞는 내역만, 받은 순서대로. 조건이 모두 맞아야 한다 */
export function filterEntries(
  entries: readonly MonthEntry[],
  filter: EntryFilter,
  ruleIds: ReadonlySet<string>,
): MonthEntry[] {
  return entries.filter((e) => matches(e, filter, ruleIds))
}

export interface FilterSummary {
  /** 보이는 줄 수(예정·보내기 전 포함) */
  count: number
  /** 지출 합계. 지금 규칙대로 합계 제외 분류와 예정·보내기 전은 뺀다 */
  expense: number
  /** 수입 합계. 예정·보내기 전은 뺀다 */
  income: number
}

/** 목록 위 '거른 내역 N건 · 지출 X원 · 수입 Y원' */
export function filterSummary(shown: readonly MonthEntry[], categories: CategoryMap): FilterSummary {
  const { expense, income } = summarize(shown.filter(countsInTotals), categories)
  return { count: shown.length, expense, income }
}

/** 유형을 바꾼다. 고른 분류가 그 유형이 아니면(지운 분류 포함) 모든 분류로 돌린다. 전체로 바꾸면 분류는 그대로 */
export function withType(
  filter: EntryFilter,
  type: TransactionType | null,
  categories: CategoryMap,
): EntryFilter {
  const keep =
    filter.categoryId === null || type === null || categories.get(filter.categoryId)?.type === type
  return { ...filter, type, categoryId: keep ? filter.categoryId : null }
}

/** 분류 고르기 목록: 그 유형의 분류를 분류 순서대로. 전체면 지출 다음 수입 */
export function categoryChoices(
  categories: readonly Category[],
  type: TransactionType | null,
): Category[] {
  const types: TransactionType[] = type === null ? ['expense', 'income'] : [type]
  return types.flatMap((t) =>
    categories.filter((c) => c.type === t).sort((a, b) => a.sortOrder - b.sortOrder),
  )
}

/**
 * 결제수단 고르기 목록: 지금까지 쓴 라벨(최근에 쓴 것부터).
 * 고른 라벨이 목록에서 사라졌으면(그 내역을 지우거나 고쳐서) 맨 뒤에 남겨, 지금 걸린 조건이 보이게 한다
 */
export function paymentChoices(methods: readonly string[], filter: EntryFilter): string[] {
  const { payment } = filter
  if (payment.kind !== 'label' || methods.includes(payment.label)) return [...methods]
  return [...methods, payment.label]
}
