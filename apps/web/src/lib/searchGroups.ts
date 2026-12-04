import {
  formatWon,
  monthLabel,
  monthOf,
  summarize,
  type CategoryMap,
  type MonthEntry,
  type YearMonth,
} from '@gagyeboo/shared/ledger'

// 검색 결과(모든 달)를 달별로 묶어 '2026년 11월 · 3건 · 지출 120,000원'처럼 보인다

export interface MonthGroup {
  month: YearMonth
  items: MonthEntry[]
  /** 그 달의 결과 수(예정 포함) */
  count: number
  /** 지출 합계. 지금 규칙대로 합계 제외 분류와 예정은 뺀다 */
  expense: number
  /** 수입 합계. 예정은 뺀다 */
  income: number
}

/** 달마다 묶는다. 받은 순서(거래일이 늦은 것부터)를 그대로 지킨다 */
export function groupByMonth(items: readonly MonthEntry[], categories: CategoryMap): MonthGroup[] {
  const byMonth = new Map<YearMonth, MonthEntry[]>()
  for (const item of items) {
    const month = monthOf(item.date)
    const list = byMonth.get(month)
    if (list) list.push(item)
    else byMonth.set(month, [item])
  }
  return [...byMonth.entries()].map(([month, list]) => {
    const { expense, income } = summarize(
      list.filter((e) => !e.planned),
      categories,
    )
    return { month, items: list, count: list.length, expense, income }
  })
}

/** 달 머리글. 지출·수입은 있을 때만 붙인다 */
export function monthHeading(group: MonthGroup): string {
  const parts = [monthLabel(group.month), `${group.count}건`]
  if (group.expense > 0) parts.push(`지출 ${formatWon(group.expense)}`)
  if (group.income > 0) parts.push(`수입 ${formatWon(group.income)}`)
  return parts.join(' · ')
}
