import { freshLedgerState, type Person, type Transaction } from '@gagyeboo/shared/ledger'
import { describe, expect, it } from 'vitest'
import { localCategoryId } from '../data/localLedger'
import { ownerTotals } from './ownerTotals'

const categories = new Map(freshLedgerState(localCategoryId).categories.map((c) => [c.id, c]))
const saving = [...categories.values()].find((c) => c.name === '저축')!

const people: Person[] = [
  { id: 'jinwoo', name: '진우', sortOrder: 0, hiddenMonth: null },
  { id: 'iseo', name: '이서', sortOrder: 1, hiddenMonth: null },
]

let seq = 0
const tx = (patch: Partial<Transaction> & Pick<Transaction, 'amount'>): Transaction => ({
  id: `t${++seq}`,
  type: 'expense',
  date: '2026-12-01',
  categoryId: 'expense-1',
  paymentMethod: null,
  memo: null,
  merchant: null,
  owner: 'shared',
  excludeFromTotal: false,
  createdAt: '',
  updatedAt: '',
  recurringRuleId: null,
  occurrenceDate: null,
  deletedAt: null,
  ...patch,
})

describe('사람별 합계 줄', () => {
  it('그달 지출을 공용 · 진우 · 이서 순서로 나눈다(0원인 몫도 적는다)', () => {
    expect(
      ownerTotals(
        [
          tx({ amount: 420_000, owner: 'jinwoo' }),
          tx({ amount: 310_000, owner: 'iseo' }),
          tx({ amount: 520_000 }),
          // 월 요약 지출과 같은 규칙: 수입·합계 제외 분류는 세지 않는다
          tx({ amount: 3_500_000, owner: 'jinwoo', type: 'income', categoryId: 'income-1' }),
          tx({ amount: 1_000_000, owner: 'iseo', categoryId: saving.id }),
        ],
        categories,
        people,
        '2026-12',
      ),
    ).toEqual([
      { owner: 'shared', label: '공용', amount: 520_000 },
      { owner: 'jinwoo', label: '진우', amount: 420_000 },
      { owner: 'iseo', label: '이서', amount: 310_000 },
    ])
    expect(ownerTotals([tx({ amount: 5_000, owner: 'iseo' })], categories, people, '2026-12')).toEqual([
      { owner: 'shared', label: '공용', amount: 0 },
      { owner: 'jinwoo', label: '진우', amount: 0 },
      { owner: 'iseo', label: '이서', amount: 5_000 },
    ])
  })

  it('그달 지출이 없으면(수입·합계 제외만 있어도) 보이지 않는다(null)', () => {
    expect(ownerTotals([], categories, people, '2026-12')).toBeNull()
    expect(
      ownerTotals(
        [
          tx({ amount: 3_500_000, type: 'income', categoryId: 'income-1' }),
          tx({ amount: 1_000_000, categoryId: saving.id }),
        ],
        categories,
        people,
        '2026-12',
      ),
    ).toBeNull()
  })

  it('전에 뺀 사람은 그 달 지출이 있을 때만 나온다', () => {
    const left = people.map((p) => (p.id === 'iseo' ? { ...p, hiddenMonth: '2026-11' } : p))
    const owners = (txs: Transaction[]) => ownerTotals(txs, categories, left, '2026-12')?.map((r) => r.owner)
    expect(owners([tx({ amount: 1_000 })])).toEqual(['shared', 'jinwoo'])
    expect(owners([tx({ amount: 1_000, owner: 'iseo' })])).toEqual(['shared', 'jinwoo', 'iseo'])
  })
})
