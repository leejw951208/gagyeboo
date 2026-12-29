import { groupByDay, type Category, type MonthEntry, type TransactionInput } from '@gagyeboo/shared/ledger'
import { describe, expect, it } from 'vitest'
import type { OutboxItem } from '../data/outbox'
import { filterEntries, filterSummary, NO_FILTER } from './entryFilter'
import { countsInTotals, isPendingEntry, pendingEntries } from './pending'
import { canPick, pickedIds, togglePick } from './picking'

// 보내기 전 내역(보낼 줄)을 그 달 목록·달력에 보이게 하는 표시용 내역. 합계에는 넣지 않는다

const dining: Category = {
  id: 'c-dining',
  type: 'expense',
  name: '외식',
  sortOrder: 0,
  excludeFromTotal: false,
  icon: null,
  color: null,
  monthlyLimit: null,
}
const categories = new Map([[dining.id, dining]])

const saved = (id: string, patch: Partial<MonthEntry> = {}): MonthEntry => ({
  id,
  type: 'expense',
  amount: 10_000,
  date: '2026-12-04',
  categoryId: dining.id,
  paymentMethod: null,
  merchant: null,
  owner: 'shared',
  excludeFromTotal: false,
  memo: null,
  recurringRuleId: null,
  occurrenceDate: null,
  createdAt: '2026-12-04T01:00:00.000Z',
  updatedAt: '2026-12-04T01:00:00.000Z',
  deletedAt: null,
  planned: false,
  ...patch,
})

const input = (patch: Partial<TransactionInput> = {}): TransactionInput => ({
  type: 'expense',
  amount: 7_000,
  date: '2026-12-04',
  categoryId: dining.id,
  paymentMethod: ' 현금 ',
  memo: '',
  ...patch,
})

const item = (id: string, patch: Partial<TransactionInput> = {}, error: string | null = null): OutboxItem => ({
  id,
  input: input(patch),
  queuedAt: '2026-12-04T09:00:00.000Z',
  error,
})

describe('보내기 전 내역', () => {
  it('그 달의 것만 내역 모양으로 바꾼다. 글자는 다듬고, 거절 문구를 함께 둔다', () => {
    const items = [
      item('p-1', { merchant: '스타벅스' }),
      item('p-2', { date: '2026-11-30' }),
      item('p-3', { type: 'income', categoryId: 'c-pay' }, '카테고리를 고르세요.'),
    ]
    const rows = pendingEntries(items, '2026-12', [])
    expect(rows).toEqual([
      {
        id: 'p-1',
        type: 'expense',
        amount: 7_000,
        date: '2026-12-04',
        categoryId: dining.id,
        paymentMethod: '현금',
        memo: null,
        merchant: '스타벅스',
        // 몫을 담지 않은 줄(몫 칸이 생기기 전에 넣은 것)은 서버처럼 공용으로 보인다
        owner: 'shared',
        // 합계 제외 칸이 없는 줄은 서버처럼 합계에 넣음
        excludeFromTotal: false,
        recurringRuleId: null,
        occurrenceDate: null,
        createdAt: '2026-12-04T09:00:00.000Z',
        updatedAt: '2026-12-04T09:00:00.000Z',
        deletedAt: null,
        planned: false,
        pending: { error: null },
      },
      expect.objectContaining({ id: 'p-3', type: 'income', pending: { error: '카테고리를 고르세요.' } }),
    ])
    expect(rows.every(isPendingEntry)).toBe(true)
    expect(isPendingEntry(saved('a'))).toBe(false)
  })

  it('줄에 담은 몫을 그대로 보인다', () => {
    const rows = pendingEntries([item('p-1', { owner: 'iseo' }), item('p-2', { owner: 'jinwoo' })], '2026-12', [])
    expect(rows.map((e) => e.owner)).toEqual(['iseo', 'jinwoo'])
  })

  it('서버 목록에 같은 id가 이미 있으면(보냈는데 아직 줄에서 빼지 못함) 두 번 보이지 않게 뺀다', () => {
    expect(pendingEntries([item('a'), item('p-1')], '2026-12', [saved('a')]).map((e) => e.id)).toEqual(['p-1'])
  })

  it('일별 합계에는 넣지 않고 그 날 목록에는 보인다', () => {
    const rows = [saved('a'), saved('b', { type: 'income', amount: 50_000 }), ...pendingEntries([item('p-1'), item('p-2', { type: 'income', amount: 9_000 })], '2026-12', [])]
    const [day] = groupByDay(rows, categories, countsInTotals)
    expect(day.items.map((e) => e.id).sort()).toEqual(['a', 'b', 'p-1', 'p-2'])
    expect({ income: day.income, expense: day.expense }).toEqual({ income: 50_000, expense: 10_000 })
    // 예정도 그대로 빠진다
    expect(countsInTotals(saved('r', { planned: true }))).toBe(false)
    expect(countsInTotals(saved('a'))).toBe(true)
  })

  it('필터는 보내기 전 내역에도 걸리지만(반복만이면 빠짐), 거른 요약의 금액에는 넣지 않는다', () => {
    const rows = [saved('a'), ...pendingEntries([item('p-1'), item('p-2', { type: 'income', amount: 9_000 })], '2026-12', [])]
    expect(filterEntries(rows, { ...NO_FILTER, type: 'expense' }, new Set()).map((e) => e.id)).toEqual(['a', 'p-1'])
    expect(filterEntries(rows, { ...NO_FILTER, recurring: 'only' }, new Set())).toEqual([])
    expect(filterSummary(rows, categories)).toEqual({ count: 3, expense: 10_000, income: 0 })
  })

  it('여러 건 지우기로 고를 수 없다(서버에 없는 내역)', () => {
    const [pending] = pendingEntries([item('p-1')], '2026-12', [])
    expect(canPick([pending])).toBe(false)
    expect(canPick([pending, saved('a')])).toBe(true)
    expect(togglePick(new Set(), pending)).toEqual(new Set())
    expect(pickedIds([saved('a'), pending], new Set(['a', 'p-1']))).toEqual(['a'])
  })
})
