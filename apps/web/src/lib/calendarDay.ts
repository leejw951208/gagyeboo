import type { Totals } from '@gagyeboo/shared/ledger'
import type { AmountKind } from './amountKind'

export interface DayLine {
  kind: AmountKind
  amount: number
  /** 아직 날짜가 오지 않은 반복 회차의 금액(흐리게) */
  planned: boolean
}

type DayAmounts = Pick<Totals, 'income' | 'expense' | 'excludedExpense'>

const KINDS: readonly [AmountKind, keyof DayAmounts][] = [
  ['income', 'income'],
  ['expense', 'expense'],
  ['excluded', 'excludedExpense'],
]

/**
 * 달력 칸에 적을 줄. 수입·지출·합계 제외 순서로, 종류마다 실제 합계가 있으면 그것을,
 * 없고 예정만 있으면 예정 금액을 적는다. 둘 다 없으면 그 줄은 없다.
 */
export function calendarDayLines(real?: DayAmounts, planned?: DayAmounts): DayLine[] {
  const lines: DayLine[] = []
  for (const [kind, key] of KINDS) {
    const r = real?.[key] ?? 0
    const p = planned?.[key] ?? 0
    if (r > 0) lines.push({ kind, amount: r, planned: false })
    else if (p > 0) lines.push({ kind, amount: p, planned: true })
  }
  return lines
}
