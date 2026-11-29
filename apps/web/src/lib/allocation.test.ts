import { describe, expect, it } from 'vitest'
import type { Allocation, MonthEntry } from '../data/types'
import { summarizeAllocation } from './allocation'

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
