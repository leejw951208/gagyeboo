import { daysInMonth, monthOf, type IsoDate, type YearMonth } from './date.js'
import { isAllocationOwner } from './owner.js'
import type { Allocation, AllocationGroup, Category, MonthEntry, Transaction } from './types.js'

/** 하루 금액 보기 값이 없는 예전 분배에서 켜진 것으로 보는 항목 이름. 분배를 시작할 때도 이 항목만 켠다 */
export const DAILY_DEFAULT_GROUP = '생활비'

export interface AllocationRow {
  group: AllocationGroup
  /** 그 달 기록된 지출 중 이 항목에 들어가는 것(groupForEntry)의 합 */
  actual: number
  /** 아직 기록되지 않은 예정 반복 지출의 합. 실제에는 넣지 않는다 */
  planned: number
}

export interface AllocationSummary {
  /** 기록된 수입 + 예정 반복 수입 */
  income: number
  /** 계획 합계 */
  allocated: number
  /** 수입 − 계획 합계. 음수면 계획이 수입보다 많다 */
  unallocated: number
  rows: AllocationRow[]
  /** 기록된 지출 중 어느 항목에도 들어가지 않는 것의 합 */
  unmapped: number
}

/** 지출 합계에서 빼는(합계 제외) 분류 id. groupForEntry·summarizeAllocation에 넘긴다 */
export function excludedCategoryIds(
  categories: Iterable<Pick<Category, 'id' | 'excludeFromTotal'>>,
): ReadonlySet<string> {
  const ids = new Set<string>()
  for (const c of categories) if (c.excludeFromTotal) ids.add(c.id)
  return ids
}

/**
 * 지출 하나가 들어갈 분배 항목. 분배 칸(실제·예정·묶지 않은 지출), 하루에 써도 되는 금액,
 * 분배 계획 80%·100% 알림이 모두 이 규칙을 쓴다.
 * 1. 몫이 진우·이서이고 그 사람의 항목이 있으면 그 항목(분류는 보지 않는다).
 *    단 합계 제외 분류(저축·투자 등, excludedIds)는 사람 몫이어도 용돈이 아니라 분류로 센다
 * 2. 아니면(공용이거나, 그 사람의 항목이 없거나, 합계 제외 분류면) 그 분류를 묶은 항목
 * 3. 둘 다 없으면 null(묶지 않은 지출)
 */
export function groupForEntry<G extends Pick<AllocationGroup, 'categoryIds' | 'owner'>>(
  groups: readonly G[],
  entry: Pick<Transaction, 'categoryId' | 'owner'>,
  excludedIds: ReadonlySet<string>,
): G | null {
  if (isAllocationOwner(entry.owner) && !excludedIds.has(entry.categoryId)) {
    const own = groups.find((g) => g.owner === entry.owner)
    if (own) return own
  }
  return groups.find((g) => g.categoryIds.includes(entry.categoryId)) ?? null
}

/**
 * 그 달 내역(예정 포함)을 분배 항목별로 나눈다. 지출을 어느 항목에 넣을지는 groupForEntry.
 * excludedIds는 합계 제외 분류 id(excludedCategoryIds)
 */
export function summarizeAllocation(
  allocation: Allocation,
  entries: readonly MonthEntry[],
  excludedIds: ReadonlySet<string>,
): AllocationSummary {
  const rows: AllocationRow[] = allocation.groups.map((group) => ({ group, actual: 0, planned: 0 }))
  const rowByGroup = new Map(rows.map((row) => [row.group, row]))

  let income = 0
  let unmapped = 0
  for (const entry of entries) {
    if (entry.type === 'income') {
      income += entry.amount
      continue
    }
    const group = groupForEntry(allocation.groups, entry, excludedIds)
    const row = group ? rowByGroup.get(group) : undefined
    if (entry.planned) {
      if (row) row.planned += entry.amount
    } else if (row) {
      row.actual += entry.amount
    } else {
      unmapped += entry.amount
    }
  }

  const allocated = allocation.groups.reduce((sum, g) => sum + g.amount, 0)
  return { income, allocated, unallocated: income - allocated, rows, unmapped }
}

/** 이 항목 줄에 하루에 써도 되는 금액을 보일지. 값이 없는 예전 분배는 이름이 생활비인 항목만 켜진 것으로 본다 */
export function showsDaily(group: Pick<AllocationGroup, 'name' | 'daily'>): boolean {
  return group.daily ?? group.name === DAILY_DEFAULT_GROUP
}

/**
 * 하루에 써도 되는 금액(원): (계획 − 기록된 지출 − 이번 달 남은 예정 반복 지출) ÷ 오늘부터 말일까지 남은 날 수(오늘 포함).
 * 원 단위로 내린다. 이번 달(오늘이 든 달)이 아니거나 0 이하면 null(보이지 않는다. 이미 '넘음'·'다 씀'이 보인다).
 * 예정 반복 지출은 날짜가 오기 전의 회차라, 곧 나갈 돈이 남은 돈처럼 보이지 않게 미리 뺀다
 */
export function dailyAllowance(
  row: Pick<AllocationRow, 'group' | 'actual' | 'planned'>,
  month: YearMonth,
  today: IsoDate,
): number | null {
  if (monthOf(today) !== month) return null
  const left = row.group.amount - row.actual - row.planned
  if (left <= 0) return null
  const [y, m, d] = today.split('-').map(Number)
  const perDay = Math.floor(left / (daysInMonth(y, m) - d + 1))
  return perDay > 0 ? perDay : null
}
