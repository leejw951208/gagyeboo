import { describe, expect, it } from 'vitest'
import { calendarDayLines } from './calendarDay'

const none = { income: 0, expense: 0, excludedExpense: 0 }

describe('calendarDayLines', () => {
  it('수입·지출·합계 제외 지출을 이 순서로 적는다', () => {
    const real = { income: 30000, expense: 12000, excludedExpense: 500000 }
    expect(calendarDayLines(real, undefined)).toEqual([
      { kind: 'income', amount: 30000, planned: false },
      { kind: 'expense', amount: 12000, planned: false },
      { kind: 'excluded', amount: 500000, planned: false },
    ])
  })

  it('합계 제외 지출만 있는 날도 금액을 적는다', () => {
    expect(calendarDayLines({ ...none, excludedExpense: 100000 }, undefined)).toEqual([
      { kind: 'excluded', amount: 100000, planned: false },
    ])
  })

  it('실제 합계가 없는 줄은 예정 금액을 예정으로 적는다', () => {
    const real = { ...none, expense: 5000 }
    const planned = { income: 2000000, expense: 9000, excludedExpense: 300000 }
    expect(calendarDayLines(real, planned)).toEqual([
      { kind: 'income', amount: 2000000, planned: true },
      { kind: 'expense', amount: 5000, planned: false },
      { kind: 'excluded', amount: 300000, planned: true },
    ])
  })

  it('아무것도 없으면 빈 목록', () => {
    expect(calendarDayLines(undefined, undefined)).toEqual([])
    expect(calendarDayLines(none, none)).toEqual([])
  })
})
