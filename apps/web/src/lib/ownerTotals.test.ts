import { freshLedgerState, type Transaction } from '@gagyeboo/shared/ledger'
import { describe, expect, it } from 'vitest'
import { localCategoryId } from '../data/localLedger'
import { ownerTotals } from './ownerTotals'

const categories = new Map(freshLedgerState(localCategoryId).categories.map((c) => [c.id, c]))
const saving = [...categories.values()].find((c) => c.name === '저축')!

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
  it('그달 지출을 진우 · 이서 · 공용 순서로 나눈다(0원인 몫도 적는다)', () => {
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
      ),
    ).toEqual([
      { owner: 'jinwoo', label: '진우', amount: 420_000 },
      { owner: 'iseo', label: '이서', amount: 310_000 },
      { owner: 'shared', label: '공용', amount: 520_000 },
    ])
    expect(ownerTotals([tx({ amount: 5_000, owner: 'iseo' })], categories)).toEqual([
      { owner: 'jinwoo', label: '진우', amount: 0 },
      { owner: 'iseo', label: '이서', amount: 5_000 },
      { owner: 'shared', label: '공용', amount: 0 },
    ])
  })

  it('그달 지출이 없으면(수입·합계 제외만 있어도) 보이지 않는다(null)', () => {
    expect(ownerTotals([], categories)).toBeNull()
    expect(
      ownerTotals(
        [
          tx({ amount: 3_500_000, type: 'income', categoryId: 'income-1' }),
          tx({ amount: 1_000_000, categoryId: saving.id }),
        ],
        categories,
      ),
    ).toBeNull()
  })
})
