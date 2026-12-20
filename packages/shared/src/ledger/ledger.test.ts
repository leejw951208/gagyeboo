import { describe, expect, it } from 'vitest'
import { freshLedgerState } from './core.js'
import type { Transaction, TransactionInput } from './types.js'
import {
  excludedCategoryNames,
  expenseByCategory,
  groupByDay,
  moveTotalWarning,
  summarize,
} from './ledger.js'

const categories = new Map(
  freshLedgerState((type, index) => `${type}-${index + 1}`).categories.map((c) => [c.id, c]),
)
const idOf = (type: 'income' | 'expense', name: string) =>
  [...categories.values()].find((c) => c.type === type && c.name === name)!.id

let seq = 0
function tx(input: Partial<TransactionInput> & Pick<TransactionInput, 'amount' | 'date'>): Transaction {
  seq += 1
  const type = input.type ?? 'expense'
  return {
    id: `t${seq}`,
    type,
    categoryId: input.categoryId ?? idOf(type, type === 'income' ? '급여' : '식비'),
    paymentMethod: null,
    memo: null,
    merchant: null,
    owner: 'shared',
    excludeFromTotal: false,
    createdAt: `2026-11-29T00:00:${String(seq).padStart(2, '0')}Z`,
    updatedAt: '',
    recurringRuleId: null,
    occurrenceDate: null,
    deletedAt: null,
    ...input,
  }
}

const sample = [
  tx({ type: 'income', amount: 3_500_000, date: '2026-11-25' }),
  tx({ amount: 12_000, date: '2026-11-28', categoryId: idOf('expense', '외식') }),
  tx({ amount: 48_000, date: '2026-11-28' }),
  tx({ amount: 500_000, date: '2026-11-25', categoryId: idOf('expense', '저축') }),
  tx({ amount: 23_000, date: '2026-11-03', categoryId: idOf('expense', '교통') }),
]

describe('summarize', () => {
  it('저축처럼 합계 제외 분류는 지출에서 빼고 따로 모은다', () => {
    expect(summarize(sample, categories)).toEqual({
      income: 3_500_000,
      expense: 83_000,
      excludedExpense: 500_000,
      remaining: 3_417_000,
    })
  })

  it('지출 1건 합계 제외는 보통 분류여도 지출에서 빼고 합계 제외로 모은다. 수입은 켜져 있어도 수입', () => {
    const own = tx({ amount: 30_000, date: '2026-11-28', excludeFromTotal: true })
    const income = tx({ type: 'income', amount: 1_000, date: '2026-11-28', excludeFromTotal: true })
    expect(summarize([...sample, own, income], categories)).toEqual({
      income: 3_501_000,
      expense: 83_000,
      excludedExpense: 530_000,
      remaining: 3_418_000,
    })
  })

  it('거래가 없으면 모두 0', () => {
    expect(summarize([], categories)).toEqual({
      income: 0,
      expense: 0,
      excludedExpense: 0,
      remaining: 0,
    })
  })
})

describe('groupByDay', () => {
  it('최근 날짜부터, 같은 날은 나중에 적은 것부터 묶고 일별 합계를 낸다', () => {
    const groups = groupByDay(sample, categories)
    expect(groups.map((g) => g.date)).toEqual(['2026-11-28', '2026-11-25', '2026-11-03'])
    expect(groups[0].items.map((t) => t.amount)).toEqual([48_000, 12_000])
    expect(groups[0].expense).toBe(60_000)
    expect(groups[1]).toMatchObject({ income: 3_500_000, expense: 0, excludedExpense: 500_000 })
  })
  it('세지 않을 내역(예정)은 목록에는 두고 일별 합계에서 뺀다', () => {
    const planned = tx({ amount: 9_999, date: '2026-11-28' })
    const groups = groupByDay([...sample, planned], categories, (t) => t !== planned)
    const day = groups.find((g) => g.date === '2026-11-28')!
    expect(day.items).toContain(planned)
    expect(day.expense).toBe(60_000)
  })
})

describe('expenseByCategory', () => {
  it('지출 합계 대비 비율을 내고, 합계 제외 분류는 따로 둔다', () => {
    const { counted, excluded, total } = expenseByCategory(sample, categories)
    expect(total).toBe(83_000)
    expect(counted.map((r) => [r.name, r.amount])).toEqual([
      ['식비', 48_000],
      ['교통', 23_000],
      ['외식', 12_000],
    ])
    expect(counted[0].share).toBeCloseTo(48_000 / 83_000)
    expect(excluded).toEqual([
      { categoryId: idOf('expense', '저축'), name: '저축', amount: 500_000, count: 1, share: 0 },
    ])
  })
})

describe('expenseByCategory: 지출 1건 합계 제외', () => {
  it('그 분류 이름으로 합계 제외에 따로 모으고, 같은 분류의 나머지 지출은 세는 쪽에 남는다', () => {
    const own = tx({ amount: 30_000, date: '2026-11-28', excludeFromTotal: true })
    const { counted, excluded, total } = expenseByCategory([...sample, own], categories)
    expect(total).toBe(83_000)
    expect(counted.find((r) => r.name === '식비')).toMatchObject({ amount: 48_000, count: 1 })
    expect(excluded.map((r) => [r.name, r.amount, r.share])).toEqual([
      ['저축', 500_000, 0],
      ['식비', 30_000, 0],
    ])
    expect(excludedCategoryNames([...sample, own], categories)).toEqual(['저축', '식비'])
  })
})

describe('moveTotalWarning', () => {
  const saving = categories.get(idOf('expense', '저축'))!
  const etc = categories.get(idOf('expense', '기타'))!
  it('합계 제외가 같으면 경고하지 않는다', () => {
    expect(moveTotalWarning(etc, categories.get(idOf('expense', '식비'))!, { transactions: 3, rules: 1 })).toBeNull()
  })
  it('지난 내역이 있으면 지난 달 합계, 반복 항목이 있으면 앞으로의 합계를 알려 준다', () => {
    expect(moveTotalWarning(saving, etc, { transactions: 2, rules: 0 })).toBe(
      '옮긴 내역이 지출 합계에 더해져서 지난 달 지출 합계가 늘어나요.',
    )
    expect(moveTotalWarning(saving, etc, { transactions: 0, rules: 1 })).toBe(
      '옮긴 반복 항목은 앞으로 지출 합계에 더해져요.',
    )
    expect(moveTotalWarning(saving, etc, { transactions: 2, rules: 1 })).toBe(
      '옮긴 내역이 지출 합계에 더해져서 지난 달 지출 합계가 늘어나요. 반복 항목도 앞으로 지출 합계에 더해져요.',
    )
    expect(moveTotalWarning(etc, saving, { transactions: 0, rules: 1 })).toBe(
      '옮긴 반복 항목은 앞으로 지출 합계에서 빠져요.',
    )
  })
})

describe('excludedCategoryNames', () => {
  it('지출 합계에서 뺀 분류 이름을 금액이 큰 순서로', () => {
    expect(excludedCategoryNames(sample, categories)).toEqual(['저축'])
    const eatingOut = { ...categories.get(idOf('expense', '외식'))!, excludeFromTotal: true }
    const withEatingOut = new Map(categories).set(eatingOut.id, eatingOut)
    expect(excludedCategoryNames(sample, withEatingOut)).toEqual(['저축', '외식'])
    expect(excludedCategoryNames([], categories)).toEqual([])
  })
})
