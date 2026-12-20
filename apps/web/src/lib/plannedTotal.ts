import type { Totals } from '@gagyeboo/shared/ledger'

/**
 * 월 요약 '예정 포함 지출': 그 달 기록된 지출 + 날짜가 오기 전의 예정 지출(반복 회차·직접 적은 것).
 * 둘 다 지출 합계에서 뺀 분류(저축 등)는 들어 있지 않다(summarize의 expense).
 * 예정 지출이 없으면 지출과 같아 줄을 보이지 않도록 null
 */
export function expenseWithPlanned(recorded: Totals, planned: Totals): number | null {
  return planned.expense > 0 ? recorded.expense + planned.expense : null
}
