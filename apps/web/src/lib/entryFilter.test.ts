import type { Category, MonthEntry } from '@gagyeboo/shared/ledger'
import { describe, expect, it } from 'vitest'
import {
  NO_FILTER,
  categoryChoices,
  filterEntries,
  filterSummary,
  isFiltering,
  paymentChoices,
  withType,
  type EntryFilter,
} from './entryFilter'

const category = (id: string, type: Category['type'], name: string, excludeFromTotal = false): Category => ({
  id,
  type,
  name,
  sortOrder: 0,
  excludeFromTotal,
  icon: null,
  color: null,
  monthlyLimit: null,
})

const dining = category('c-dining', 'expense', '외식')
const food = category('c-food', 'expense', '식비')
const saving = category('c-saving', 'expense', '저축', true)
const pay = category('c-pay', 'income', '급여')
const categories = new Map([dining, food, saving, pay].map((c) => [c.id, c]))

const entry = (id: string, patch: Partial<MonthEntry> = {}): MonthEntry => ({
  id,
  type: 'expense',
  amount: 10_000,
  date: '2026-11-28',
  categoryId: dining.id,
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

const ruleIds = new Set(['r-live'])
const lunch = entry('lunch', { amount: 12_000, paymentMethod: '신한카드', owner: 'jinwoo' })
const groceries = entry('groceries', { categoryId: food.id, amount: 30_000, paymentMethod: '현금', owner: 'iseo' })
const cash = entry('cash', { amount: 8_000 })
const savings = entry('savings', {
  categoryId: saving.id,
  amount: 500_000,
  paymentMethod: '신한카드',
  recurringRuleId: 'r-live',
  occurrenceDate: '2026-11-25',
})
const salary = entry('salary', {
  type: 'income',
  categoryId: pay.id,
  owner: 'jinwoo',
  amount: 3_500_000,
  recurringRuleId: 'r-live',
  occurrenceDate: '2026-11-25',
})
const plannedRent = entry('rule:r-live:2026-11-30', {
  amount: 700_000,
  date: '2026-11-30',
  paymentMethod: '신한카드',
  recurringRuleId: 'r-live',
  occurrenceDate: '2026-11-30',
  planned: true,
})
// 반복 항목이 지워져 연결만 남은 내역은 일반 내역으로 본다
const orphan = entry('orphan', { recurringRuleId: 'r-gone', occurrenceDate: '2026-11-10' })
const month = [lunch, groceries, cash, savings, salary, plannedRent, orphan]

const ids = (filter: Partial<EntryFilter>) =>
  filterEntries(month, { ...NO_FILTER, ...filter }, ruleIds).map((e) => e.id)

describe('내역 필터', () => {
  it('아무것도 고르지 않으면 그대로 두고, 걸린 것이 없다고 본다', () => {
    expect(filterEntries(month, NO_FILTER, ruleIds)).toEqual(month)
    expect(isFiltering(NO_FILTER)).toBe(false)
    expect(isFiltering({ ...NO_FILTER, type: 'expense' })).toBe(true)
    expect(isFiltering({ ...NO_FILTER, categoryId: food.id })).toBe(true)
    expect(isFiltering({ ...NO_FILTER, payment: { kind: 'none' } })).toBe(true)
    expect(isFiltering({ ...NO_FILTER, payment: { kind: 'label', label: '현금' } })).toBe(true)
    expect(isFiltering({ ...NO_FILTER, recurring: 'only' })).toBe(true)
    expect(isFiltering({ ...NO_FILTER, recurring: 'exclude' })).toBe(true)
    expect(isFiltering({ ...NO_FILTER, owner: 'shared' })).toBe(true)
    expect(NO_FILTER.owner).toBeNull()
  })

  it('사람: 그 몫만(공용도 하나의 몫)', () => {
    expect(ids({ owner: 'jinwoo' })).toEqual(['lunch', 'salary'])
    expect(ids({ owner: 'iseo' })).toEqual(['groceries'])
    expect(ids({ owner: 'shared' })).toEqual(['cash', 'savings', 'rule:r-live:2026-11-30', 'orphan'])
    expect(ids({ owner: 'jinwoo', type: 'expense' })).toEqual(['lunch'])
  })

  it('유형: 지출 또는 수입만', () => {
    expect(ids({ type: 'income' })).toEqual(['salary'])
    expect(ids({ type: 'expense' })).toEqual([
      'lunch',
      'groceries',
      'cash',
      'savings',
      'rule:r-live:2026-11-30',
      'orphan',
    ])
  })

  it('분류: 그 분류만', () => {
    expect(ids({ categoryId: food.id })).toEqual(['groceries'])
    expect(ids({ categoryId: saving.id })).toEqual(['savings'])
  })

  it('결제수단: 그 라벨만, 또는 결제수단을 적지 않은 것만', () => {
    expect(ids({ payment: { kind: 'label', label: '신한카드' } })).toEqual([
      'lunch',
      'savings',
      'rule:r-live:2026-11-30',
    ])
    expect(ids({ payment: { kind: 'label', label: '현금' } })).toEqual(['groceries'])
    expect(ids({ payment: { kind: 'none' } })).toEqual(['cash', 'salary', 'orphan'])
  })

  it('반복만: 지금 있는 반복 항목에서 나온 내역(예정 회차 포함). 연결만 남은 내역은 빠진다', () => {
    expect(ids({ recurring: 'only' })).toEqual(['savings', 'salary', 'rule:r-live:2026-11-30'])
  })

  it('반복 제외: 지금 있는 반복 항목에서 나온 내역(예정 회차 포함)을 뺀다. 연결만 남은 내역은 남는다', () => {
    expect(ids({ recurring: 'exclude' })).toEqual(['lunch', 'groceries', 'cash', 'orphan'])
  })

  it('여러 조건은 모두 맞아야 한다', () => {
    expect(
      ids({ type: 'expense', payment: { kind: 'label', label: '신한카드' }, recurring: 'only' }),
    ).toEqual(['savings', 'rule:r-live:2026-11-30'])
    expect(ids({ type: 'expense', owner: 'shared', recurring: 'exclude' })).toEqual(['cash', 'orphan'])
    expect(ids({ categoryId: dining.id, payment: { kind: 'none' } })).toEqual(['cash', 'orphan'])
    expect(ids({ type: 'income', categoryId: dining.id })).toEqual([])
  })
})

describe('거른 내역 요약', () => {
  it('건수는 보이는 줄 수(예정 포함), 지출·수입은 지금 규칙대로(합계 제외 분류와 예정은 뺀다)', () => {
    const shown = filterEntries(month, { ...NO_FILTER, payment: { kind: 'label', label: '신한카드' } }, ruleIds)
    expect(filterSummary(shown, categories)).toEqual({ count: 3, expense: 12_000, income: 0 })
    expect(filterSummary(month, categories)).toEqual({
      count: 7,
      expense: 12_000 + 30_000 + 8_000 + 10_000,
      income: 3_500_000,
    })
    expect(filterSummary([], categories)).toEqual({ count: 0, expense: 0, income: 0 })
    // 사람으로 거른 요약도 같은 규칙이다
    const jinwoo = filterEntries(month, { ...NO_FILTER, owner: 'jinwoo' }, ruleIds)
    expect(filterSummary(jinwoo, categories)).toEqual({ count: 2, expense: 12_000, income: 3_500_000 })
  })
})

describe('필터 고르기', () => {
  it('유형을 바꾸면 다른 유형의 분류는 모든 분류로 돌린다. 전체로 바꾸면 분류는 그대로', () => {
    const onDining: EntryFilter = { ...NO_FILTER, type: 'expense', categoryId: dining.id }
    expect(withType(onDining, 'income', categories)).toEqual({ ...NO_FILTER, type: 'income' })
    expect(withType(onDining, null, categories)).toEqual({ ...onDining, type: null })
    expect(withType({ ...NO_FILTER, categoryId: dining.id }, 'expense', categories)).toEqual(onDining)
    // 지운 분류(목록에 없음)를 골라 두었으면 유형을 고를 때 풀린다
    expect(withType({ ...NO_FILTER, categoryId: 'gone' }, 'expense', categories)).toEqual({
      ...NO_FILTER,
      type: 'expense',
    })
  })

  it('분류 고르기: 그 유형의 분류, 전체면 지출 다음 수입. 순서는 분류 순서', () => {
    const list = [
      { ...pay, sortOrder: 0 },
      { ...food, sortOrder: 1 },
      { ...dining, sortOrder: 0 },
      { ...saving, sortOrder: 2 },
    ]
    expect(categoryChoices(list, 'expense').map((c) => c.id)).toEqual([dining.id, food.id, saving.id])
    expect(categoryChoices(list, 'income').map((c) => c.id)).toEqual([pay.id])
    expect(categoryChoices(list, null).map((c) => c.id)).toEqual([dining.id, food.id, saving.id, pay.id])
  })

  it('결제수단 고르기: 지금까지 쓴 라벨. 고른 라벨이 목록에서 사라졌으면 맨 뒤에 남긴다', () => {
    expect(paymentChoices(['현금', '신한카드'], NO_FILTER)).toEqual(['현금', '신한카드'])
    expect(paymentChoices(['현금'], { ...NO_FILTER, payment: { kind: 'label', label: '신한카드' } })).toEqual([
      '현금',
      '신한카드',
    ])
    expect(paymentChoices(['현금'], { ...NO_FILTER, payment: { kind: 'label', label: '현금' } })).toEqual(['현금'])
  })
})
