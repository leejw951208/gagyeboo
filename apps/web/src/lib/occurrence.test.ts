import type { RecurringRule } from '@gagyeboo/shared/ledger'
import { describe, expect, it } from 'vitest'
import { fromLiveRule, isOutsideSeries } from './occurrence'

const rule = (endMonth: string | null): RecurringRule => ({
  id: 'r-1',
  frequency: 'monthly',
  anchorDate: '2026-09-25',
  endMonth,
  monthEnd: false,
  fixedCost: false,
  values: [
    {
      from: '2026-09-25',
      type: 'income',
      amount: 3_500_000,
      categoryId: 'income-1',
      paymentMethod: null,
      memo: null,
      owner: 'shared',
      excludeFromTotal: false,
    },
  ],
  skippedDates: [],
  createdAt: '',
  updatedAt: '',
})

describe('isOutsideSeries', () => {
  it('반복 기간 안의 회차는 아니다', () => {
    expect(isOutsideSeries(rule(null), '2026-12-25')).toBe(false)
    expect(isOutsideSeries(rule('2026-11'), '2026-11-25')).toBe(false)
  })

  it('반복이 끝난 뒤로 남은 회차(날짜를 앞당겨 기록해 둔 내역)는 기간 밖이다', () => {
    expect(isOutsideSeries(rule('2026-11'), '2026-12-25')).toBe(true)
  })
})

describe('fromLiveRule', () => {
  const ruleIds = new Set(['r-1'])

  it('지금 있는 반복 항목에서 나온 내역이면 참', () => {
    expect(fromLiveRule({ recurringRuleId: 'r-1' }, ruleIds)).toBe(true)
  })

  it('일반 내역과, 반복 항목이 지워져 연결만 남은 내역은 거짓', () => {
    expect(fromLiveRule({ recurringRuleId: null }, ruleIds)).toBe(false)
    expect(fromLiveRule({ recurringRuleId: 'r-gone' }, ruleIds)).toBe(false)
  })
})
