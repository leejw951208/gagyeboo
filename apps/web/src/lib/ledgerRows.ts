import { isExcluded, type CategoryMap, type MonthEntry } from '@gagyeboo/shared/ledger'
import { countsInTotals } from './pending'

/** 목록의 적요: 가맹점과 메모. 둘 다 없으면 카테고리 이름 */
export function entryNote(
  entry: Pick<MonthEntry, 'merchant' | 'memo'>,
  categoryName: string,
): string {
  return [entry.merchant, entry.memo].filter(Boolean).join(' · ') || categoryName
}

/** 그날 '계'를 적을지: 합계에 드는 지출이 2건 이상일 때만(한 건이면 그 금액이 곧 합계) */
export function showsDayTotal(items: readonly MonthEntry[], categories: CategoryMap): boolean {
  const counted = items.filter(
    (e) => e.type === 'expense' && countsInTotals(e) && !isExcluded(e, categories),
  )
  return counted.length >= 2
}
