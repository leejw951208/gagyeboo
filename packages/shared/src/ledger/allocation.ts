import { daysInMonth, monthOf, type IsoDate, type YearMonth } from './date.js'
import type { Allocation, AllocationGroup, MonthEntry } from './types.js'

/** 하루 금액 보기 값이 없는 예전 분배에서 켜진 것으로 보는 항목 이름. 분배를 시작할 때도 이 항목만 켠다 */
export const DAILY_DEFAULT_GROUP = '생활비'

export interface AllocationRow {
  group: AllocationGroup
  /** 그 달 기록된 지출 중 이 항목에 묶인 분류의 합 */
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
  /** 기록된 지출 중 어느 항목에도 묶이지 않은 분류의 합 */
  unmapped: number
}

/** 그 달 내역(예정 포함)을 분배 항목별로 나눈다 */
export function summarizeAllocation(
  allocation: Allocation,
  entries: readonly MonthEntry[],
): AllocationSummary {
  const rows: AllocationRow[] = allocation.groups.map((group) => ({ group, actual: 0, planned: 0 }))
  const rowByCategory = new Map<string, AllocationRow>()
  for (const row of rows) for (const id of row.group.categoryIds) rowByCategory.set(id, row)

  let income = 0
  let unmapped = 0
  for (const entry of entries) {
    if (entry.type === 'income') {
      income += entry.amount
      continue
    }
    const row = rowByCategory.get(entry.categoryId)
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
