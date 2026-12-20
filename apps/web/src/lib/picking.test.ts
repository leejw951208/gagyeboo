import type { MonthEntry } from '@gagyeboo/shared/ledger'
import { describe, expect, it } from 'vitest'
import { canPick, pickedIds, togglePick } from './picking'

const entry = (id: string, planned = false): MonthEntry => ({
  id,
  type: 'expense',
  amount: 12000,
  date: '2026-11-28',
  categoryId: 'c-1',
  paymentMethod: null,
  merchant: null,
  owner: 'shared',
  excludeFromTotal: false,
  memo: null,
  recurringRuleId: null,
  occurrenceDate: null,
  createdAt: '',
  updatedAt: '',
  deletedAt: null,
  planned,
})

describe('내역 고르기', () => {
  it('고른 내역 중 지금 목록에 있는, 예정이 아닌 것만 목록 순서대로 지운다', () => {
    const entries = [entry('a'), entry('rule:r-1:2026-12-25', true), entry('b'), entry('c')]
    // 'gone'은 고르는 동안 다른 기기가 지우거나 다른 달로 옮겨 목록에서 사라진 내역
    const picked = new Set(['c', 'gone', 'rule:r-1:2026-12-25', 'a'])
    expect(pickedIds(entries, picked)).toEqual(['a', 'c'])
    expect(pickedIds(entries, new Set())).toEqual([])
  })

  it('누르면 고르고, 다시 누르면 푼다. 예정 내역은 고를 수 없다', () => {
    const first = togglePick(new Set(), entry('a'))
    expect([...first]).toEqual(['a'])
    expect([...togglePick(first, entry('b'))]).toEqual(['a', 'b'])
    expect([...togglePick(first, entry('a'))]).toEqual([])
    expect(togglePick(first, entry('p', true))).toBe(first)
  })

  it('고를 수 있는 내역(예정이 아닌 것)이 있어야 고르기를 시작할 수 있다', () => {
    expect(canPick([entry('a'), entry('p', true)])).toBe(true)
    expect(canPick([entry('p', true)])).toBe(false)
    expect(canPick([])).toBe(false)
  })
})
