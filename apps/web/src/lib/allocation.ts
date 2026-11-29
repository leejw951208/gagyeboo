import type { Allocation, AllocationGroup, MonthEntry } from '../data/types'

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
