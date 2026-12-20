import type { Totals } from '@gagyeboo/shared/ledger'
import { describe, expect, it } from 'vitest'
import { expenseWithPlanned } from './plannedTotal'

// 월 요약 '예정 포함 지출': 그 달 기록된 지출 + 날짜가 오기 전의 예정 반복 지출(둘 다 합계 제외 분류는 뺀 값)

const totals = (expense: number, excludedExpense = 0, income = 0): Totals => ({
  income,
  expense,
  excludedExpense,
  remaining: income - expense,
})

describe('예정 포함 지출', () => {
  it('기록된 지출에 예정 지출을 더한다', () => {
    expect(expenseWithPlanned(totals(2_203_652), totals(239_000))).toBe(2_442_652)
  })

  it('아직 쓴 게 없는 앞으로의 달은 예정 지출만', () => {
    expect(expenseWithPlanned(totals(0), totals(1_167_808))).toBe(1_167_808)
  })

  it('예정 지출이 없으면 null(줄을 보이지 않는다). 예정 수입·합계 제외 예정만 있어도 null', () => {
    expect(expenseWithPlanned(totals(2_203_652), totals(0))).toBeNull()
    expect(expenseWithPlanned(totals(2_203_652), totals(0, 500_000, 4_072_770))).toBeNull()
  })
})
