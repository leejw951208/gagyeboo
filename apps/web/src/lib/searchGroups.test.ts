import type { Category, MonthEntry } from '@gagyeboo/shared/ledger'
import { describe, expect, it } from 'vitest'
import { groupByMonth, monthHeading } from './searchGroups'

const category = (id: string, type: Category['type'], excludeFromTotal = false): Category => ({
  id,
  type,
  name: id,
  sortOrder: 0,
  excludeFromTotal,
  icon: null,
  color: null,
  monthlyLimit: null,
})
const categories = new Map(
  [category('dining', 'expense'), category('saving', 'expense', true), category('pay', 'income')].map(
    (c) => [c.id, c],
  ),
)

const entry = (id: string, date: string, patch: Partial<MonthEntry> = {}): MonthEntry => ({
  id,
  type: 'expense',
  amount: 10_000,
  date,
  categoryId: 'dining',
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
  planned: false,
  ...patch,
})

describe('검색 결과 달별로 묶기', () => {
  it('받은 순서(거래일이 늦은 것부터)를 지키며 달마다 묶고, 건수와 지출·수입을 지금 규칙대로 센다', () => {
    const items = [
      entry('planned', '2026-12-25', { amount: 50_000, planned: true }),
      entry('a', '2026-11-28', { amount: 120_000 }),
      entry('saving', '2026-11-20', { categoryId: 'saving', amount: 300_000 }),
      entry('pay', '2026-11-10', { type: 'income', categoryId: 'pay', amount: 3_000_000 }),
      entry('old', '2025-03-02', { amount: 8_000 }),
    ]
    expect(groupByMonth(items, categories)).toEqual([
      { month: '2026-12', items: [items[0]], count: 1, expense: 0, income: 0 },
      { month: '2026-11', items: items.slice(1, 4), count: 3, expense: 120_000, income: 3_000_000 },
      { month: '2025-03', items: [items[4]], count: 1, expense: 8_000, income: 0 },
    ])
    expect(groupByMonth([], categories)).toEqual([])
  })

  it('머리글: 달 · 건수 · 지출(있을 때) · 수입(있을 때)', () => {
    const base = { items: [], month: '2026-11' }
    expect(monthHeading({ ...base, count: 3, expense: 120_000, income: 0 })).toBe(
      '2026년 11월 · 3건 · 지출 120,000원',
    )
    expect(monthHeading({ ...base, count: 2, expense: 0, income: 3_500_000 })).toBe(
      '2026년 11월 · 2건 · 수입 3,500,000원',
    )
    expect(monthHeading({ ...base, count: 4, expense: 12_000, income: 50_000 })).toBe(
      '2026년 11월 · 4건 · 지출 12,000원 · 수입 50,000원',
    )
    // 예정이나 합계 제외 분류만 있으면 건수만
    expect(monthHeading({ ...base, count: 1, expense: 0, income: 0 })).toBe('2026년 11월 · 1건')
  })
})
