import { describe, expect, it } from 'vitest'
import type { Allocation, AllocationGroup, MonthEntry } from './types.js'
import { dailyAllowance, showsDaily, summarizeAllocation } from './allocation.js'

let seq = 0
function entry(
  type: 'income' | 'expense',
  categoryId: string,
  amount: number,
  planned = false,
): MonthEntry {
  seq += 1
  return {
    id: `t${seq}`,
    type,
    amount,
    date: '2026-11-10',
    categoryId,
    paymentMethod: null,
    memo: null,
    merchant: null,
    owner: 'shared',
    createdAt: 'x',
    updatedAt: 'x',
    deletedAt: null,
    recurringRuleId: planned ? 'r1' : null,
    occurrenceDate: planned ? '2026-11-25' : null,
    planned,
  }
}

const allocation: Allocation = {
  from: '2026-11',
  groups: [
    { id: 'g-life', name: '생활비', amount: 300, categoryIds: ['c1', 'c2'] },
    { id: 'g-save', name: '저축', amount: 200, categoryIds: ['c-save'] },
  ],
}

describe('항목별 분배', () => {
  it('수입은 기록과 예정 반복 수입을 더한다', () => {
    const s = summarizeAllocation(allocation, [
      entry('income', 'i1', 100),
      entry('income', 'i1', 200, true),
    ])
    expect(s.income).toBe(300)
  })

  it('항목 실제는 묶인 분류의 기록 지출, 예정 지출은 따로', () => {
    const s = summarizeAllocation(allocation, [
      entry('expense', 'c1', 50),
      entry('expense', 'c2', 30, true),
    ])
    expect(s.rows[0]).toMatchObject({ actual: 50, planned: 30 })
    expect(s.rows[0].group.id).toBe('g-life')
  })

  it('합계 제외 분류도 묶이면 실제에 들어간다', () => {
    const s = summarizeAllocation(allocation, [entry('expense', 'c-save', 80)])
    expect(s.rows[1]).toMatchObject({ actual: 80, planned: 0 })
  })

  it('묶지 않은 분류의 기록 지출은 unmapped, 예정 지출은 넣지 않는다', () => {
    const s = summarizeAllocation(allocation, [
      entry('expense', 'c9', 12),
      entry('expense', 'c9', 99, true),
    ])
    expect(s.unmapped).toBe(12)
    expect(s.rows.every((r) => r.actual === 0)).toBe(true)
  })

  it('안 나눈 돈은 수입에서 계획 합계를 빼고 음수도 된다', () => {
    const s = summarizeAllocation(allocation, [entry('income', 'i1', 300)])
    expect(s.allocated).toBe(500)
    expect(s.unallocated).toBe(-200)
  })
})

describe('하루에 써도 되는 금액', () => {
  const group = (amount: number, over: Partial<AllocationGroup> = {}): AllocationGroup => ({
    id: 'g-life',
    name: '생활비',
    amount,
    categoryIds: ['c1'],
    ...over,
  })
  const row = (amount: number, actual: number, planned = 0) => ({ group: group(amount), actual, planned })

  it('(계획 − 기록된 지출 − 남은 예정 반복 지출) ÷ 오늘 포함 남은 날 수, 원 단위로 내린다', () => {
    // 12월 4일: 4일~31일 28일
    expect(dailyAllowance(row(1_000_000, 300_000, 100_000), '2026-12', '2026-12-04')).toBe(
      Math.floor(600_000 / 28),
    )
    expect(dailyAllowance(row(1_000_000, 300_000, 100_000), '2026-12', '2026-12-04')).toBe(21_428)
  })

  it('오늘이 1일이면 그달 날 수 전체로, 말일이면 하루로 나눈다', () => {
    expect(dailyAllowance(row(310_000, 0), '2026-12', '2026-12-01')).toBe(10_000)
    expect(dailyAllowance(row(280_000, 0), '2027-02', '2027-02-01')).toBe(10_000)
    expect(dailyAllowance(row(300_000, 0), '2026-11', '2026-11-30')).toBe(300_000)
    // 윤년 2월 말일
    expect(dailyAllowance(row(50_000, 20_000), '2028-02', '2028-02-29')).toBe(30_000)
    expect(dailyAllowance(row(290_000, 0), '2028-02', '2028-02-01')).toBe(10_000)
  })

  it('이번 달(오늘이 든 달)이 아니면 보이지 않는다', () => {
    expect(dailyAllowance(row(1_000_000, 0), '2026-11', '2026-12-04')).toBeNull()
    expect(dailyAllowance(row(1_000_000, 0), '2027-01', '2026-12-04')).toBeNull()
    // 해가 다른 같은 달
    expect(dailyAllowance(row(1_000_000, 0), '2025-12', '2026-12-04')).toBeNull()
  })

  it('계획이 없거나, 남은 돈이 0 이하이거나, 하루 1원도 안 되면 보이지 않는다', () => {
    expect(dailyAllowance(row(0, 0), '2026-12', '2026-12-04')).toBeNull()
    expect(dailyAllowance(row(500_000, 500_000), '2026-12', '2026-12-04')).toBeNull()
    expect(dailyAllowance(row(500_000, 600_000), '2026-12', '2026-12-04')).toBeNull()
    // 기록은 계획 안이지만 남은 예정 반복 지출까지 빼면 남는 게 없다
    expect(dailyAllowance(row(500_000, 300_000, 200_000), '2026-12', '2026-12-04')).toBeNull()
    expect(dailyAllowance(row(500_000, 300_000, 250_000), '2026-12', '2026-12-04')).toBeNull()
    // 27원 ÷ 28일 = 0.96… → 0원이라 보이지 않는다
    expect(dailyAllowance(row(27, 0), '2026-12', '2026-12-04')).toBeNull()
    expect(dailyAllowance(row(28, 0), '2026-12', '2026-12-04')).toBe(1)
  })

  it('summarizeAllocation의 줄(실제·예정)을 그대로 받는다', () => {
    const december: Allocation = { from: '2026-12', groups: [group(310_000)] }
    const [life] = summarizeAllocation(december, [
      { ...entry('expense', 'c1', 10_000), date: '2026-12-01' },
      { ...entry('expense', 'c1', 31_000, true), date: '2026-12-25' },
    ]).rows
    // (310,000 − 10,000 − 31,000) ÷ 28일
    expect(dailyAllowance(life, '2026-12', '2026-12-04')).toBe(Math.floor(269_000 / 28))
  })

  it('하루 금액 보기: 값이 있으면 그 값, 없으면(예전 분배) 이름이 생활비인 항목만 켜진 것으로 본다', () => {
    expect(showsDaily(group(0))).toBe(true)
    expect(showsDaily(group(0, { name: '고정비' }))).toBe(false)
    expect(showsDaily(group(0, { daily: false }))).toBe(false)
    expect(showsDaily(group(0, { name: '여행', daily: true }))).toBe(true)
  })
})
