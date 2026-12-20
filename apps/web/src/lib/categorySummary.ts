import type { CategoryShare, LimitStatus } from '@gagyeboo/shared/ledger'

// 통계 '분류별 지출'을 접어 둘 때 보일 줄: 많이 쓴 분류 몇 개와, 한도에 가깝거나 넘은 분류.
// 한도 80% 이상인 분류는 순위 밖이어도 접힌 목록에서 놓치지 않게 함께 보인다

/** 접힌 목록에 늘 보이는 분류 수(많이 쓴 순서) */
export const SUMMARY_TOP = 3

export interface SummaryRow {
  row: CategoryShare
  /** 지출 합계에서 뺀 분류(비율을 적지 않는다) */
  excluded: boolean
}

/** 접힌 줄에 붙일 한도 상태: 80% 이상(넘은 것 포함)일 때만. 그 아래는 펼친 목록에서 본다 */
export function shownLimit(limit: LimitStatus | undefined): LimitStatus | undefined {
  return limit?.nearLimit ? limit : undefined
}

/**
 * 접힌 목록의 줄. counted·excluded는 금액이 큰 순서로 받는다.
 * 앞 3개 → 그 뒤 세는 분류 중 한도 80% 이상 → 합계 제외 분류 중 한도 80% 이상.
 * hasMore는 펼치면 더 보일 분류가 있는지, total은 펼친 목록의 분류 수
 */
export function summaryRows(
  counted: readonly CategoryShare[],
  excluded: readonly CategoryShare[],
  limits: ReadonlyMap<string, LimitStatus>,
): { rows: SummaryRow[]; hasMore: boolean; total: number } {
  const near = (row: CategoryShare) => limits.get(row.categoryId)?.nearLimit === true
  const rows: SummaryRow[] = [
    ...counted.filter((row, i) => i < SUMMARY_TOP || near(row)).map((row) => ({ row, excluded: false })),
    ...excluded.filter(near).map((row) => ({ row, excluded: true })),
  ]
  const total = counted.length + excluded.length
  return { rows, hasMore: rows.length < total, total }
}
