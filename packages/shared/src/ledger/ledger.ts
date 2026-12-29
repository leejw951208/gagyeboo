import type { Category, CategoryReferences, Transaction } from './types.js'
import type { IsoDate } from './date.js'

// 월 집계 규칙
// - 수입: income 거래의 합
// - 지출: expense 거래 중 합계 제외(isExcluded)가 아닌 것의 합
// - 합계 제외: expense 거래 중 분류의 `excludeFromTotal`이 켜졌거나(저축 등)
//   그 거래의 `excludeFromTotal`이 켜진(지출 1건 합계 제외, 대신 낸 돈 등) 것의 합
// - 남은 돈: 수입 - 지출

export type CategoryMap = ReadonlyMap<string, Category>

export interface Totals {
  income: number
  expense: number
  excludedExpense: number
  remaining: number
}

/** 지출 1건 합계 제외 값이 boolean이 아닐 때. 요청 검증(../api.ts)과 장부 코어가 같은 문구를 쓴다 */
export const EXCLUDE_ERROR = '지출 합계에 넣을지 확인하세요.'

/** 지출 합계에서 빼는 지출인지: 분류가 합계 제외이거나 그 지출만 합계 제외 */
export function isExcluded(
  tx: Pick<Transaction, 'type' | 'categoryId' | 'excludeFromTotal'>,
  categories: CategoryMap,
): boolean {
  return (
    tx.type === 'expense' &&
    (tx.excludeFromTotal === true || categories.get(tx.categoryId)?.excludeFromTotal === true)
  )
}

export function summarize(txs: readonly Transaction[], categories: CategoryMap): Totals {
  let income = 0
  let expense = 0
  let excludedExpense = 0
  for (const tx of txs) {
    if (tx.type === 'income') income += tx.amount
    else if (isExcluded(tx, categories)) excludedExpense += tx.amount
    else expense += tx.amount
  }
  return { income, expense, excludedExpense, remaining: income - expense }
}

export interface DayGroup<T extends Transaction = Transaction> extends Totals {
  date: IsoDate
  items: T[]
}

/**
 * 날짜별로 묶는다. 최근 날짜가 위, 같은 날은 나중에 적은 것이 위.
 * counts가 false인 내역(예정 반복)은 목록에는 두고 일별 합계에서 뺀다.
 */
export function groupByDay<T extends Transaction>(
  txs: readonly T[],
  categories: CategoryMap,
  counts: (tx: T) => boolean = () => true,
): DayGroup<T>[] {
  const byDate = new Map<IsoDate, T[]>()
  for (const tx of txs) {
    const list = byDate.get(tx.date)
    if (list) list.push(tx)
    else byDate.set(tx.date, [tx])
  }
  return [...byDate.entries()]
    .sort(([a], [b]) => (a < b ? 1 : a > b ? -1 : 0))
    .map(([date, items]) => {
      const sorted = [...items].sort((a, b) =>
        a.createdAt < b.createdAt ? 1 : a.createdAt > b.createdAt ? -1 : 0,
      )
      return { date, items: sorted, ...summarize(sorted.filter(counts), categories) }
    })
}

export interface CategoryShare {
  categoryId: string
  name: string
  amount: number
  count: number
  /** 지출 합계 대비 비율(0~1). 합계 제외 분류는 0 */
  share: number
}

export interface CategoryBreakdown {
  counted: CategoryShare[]
  excluded: CategoryShare[]
  total: number
}

/**
 * 분류별 지출. 금액이 큰 순서.
 * 합계 제외(isExcluded: 분류가 합계 제외이거나 그 지출만 합계 제외)인 지출은 excluded에 분류별로 따로 모은다.
 * 그래서 한 분류가 counted와 excluded에 함께 있을 수 있다(그 분류의 일부 지출만 합계 제외)
 */
export function expenseByCategory(
  txs: readonly Transaction[],
  categories: CategoryMap,
): CategoryBreakdown {
  const countedSums = new Map<string, { amount: number; count: number }>()
  const excludedSums = new Map<string, { amount: number; count: number }>()
  for (const tx of txs) {
    if (tx.type !== 'expense') continue
    const sums = isExcluded(tx, categories) ? excludedSums : countedSums
    const cur = sums.get(tx.categoryId) ?? { amount: 0, count: 0 }
    cur.amount += tx.amount
    cur.count += 1
    sums.set(tx.categoryId, cur)
  }

  const rowsOf = (sums: Map<string, { amount: number; count: number }>): CategoryShare[] =>
    [...sums].map(([categoryId, { amount, count }]) => ({
      categoryId,
      name: categories.get(categoryId)?.name ?? '카테고리 없음',
      amount,
      count,
      share: 0,
    }))
  const counted = rowsOf(countedSums)
  const excluded = rowsOf(excludedSums)
  const total = counted.reduce((sum, row) => sum + row.amount, 0)

  const byAmount = (a: CategoryShare, b: CategoryShare) =>
    b.amount - a.amount || a.name.localeCompare(b.name, 'ko')
  for (const row of counted) row.share = total > 0 ? row.amount / total : 0
  return { counted: counted.sort(byAmount), excluded: excluded.sort(byAmount), total }
}

/**
 * 분류를 지우며 내역을 옮길 때, 지출 합계 제외 설정이 달라 합계가 바뀌면 알려 줄 문구.
 * 지난 내역은 지난 달 합계를, 반복 항목은 앞으로 기록될 회차의 합계를 바꾼다.
 */
export function moveTotalWarning(
  source: Category,
  target: Category,
  refs: CategoryReferences,
): string | null {
  if (source.excludeFromTotal === target.excludeFromTotal) return null
  const added = source.excludeFromTotal // 제외 → 포함이면 합계에 더해진다
  const past =
    refs.transactions > 0
      ? added
        ? '옮긴 내역이 지출 합계에 더해져서 지난 달 지출 합계가 늘어나요.'
        : '옮긴 내역이 지출 합계에서 빠져서 지난 달 지출 합계가 줄어요.'
      : null
  const future =
    refs.rules > 0
      ? `${past ? '자동 기록도' : '옮긴 자동 기록은'} 앞으로 지출 합계${added ? '에 더해져요.' : '에서 빠져요.'}`
      : null
  return [past, future].filter(Boolean).join(' ') || null
}

/** 이 내역들 중 지출 합계에서 뺀 분류 이름. 금액이 큰 순서 */
export function excludedCategoryNames(txs: readonly Transaction[], categories: CategoryMap): string[] {
  return expenseByCategory(txs, categories).excluded.map((row) => row.name)
}
