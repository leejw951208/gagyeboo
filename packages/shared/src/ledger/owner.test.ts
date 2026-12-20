import { describe, expect, it } from 'vitest'
import { freshLedgerState } from './core.js'
import { summarize } from './ledger.js'
import { DEFAULT_OWNER, OWNERS, OWNER_LABELS, expenseByOwner, isOwner } from './owner.js'
import type { Transaction } from './types.js'

const categories = new Map(
  freshLedgerState((type, index) => `${type}-${index + 1}`).categories.map((c) => [c.id, c]),
)
const idOf = (type: 'income' | 'expense', name: string) =>
  [...categories.values()].find((c) => c.type === type && c.name === name)!.id

let seq = 0
function tx(patch: Partial<Transaction> & Pick<Transaction, 'amount'>): Transaction {
  seq += 1
  const type = patch.type ?? 'expense'
  return {
    id: `t${seq}`,
    type,
    date: '2026-12-01',
    categoryId: idOf(type, type === 'income' ? '급여' : '식비'),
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
  }
}

describe('몫 이름표', () => {
  it('진우·이서·공용 세 가지이고 이름표는 한곳에 있다. 고르지 않으면 공용', () => {
    expect(OWNERS).toEqual(['jinwoo', 'iseo', 'shared'])
    expect(OWNERS.map((o) => OWNER_LABELS[o])).toEqual(['진우', '이서', '공용'])
    expect(DEFAULT_OWNER).toBe('shared')
  })

  it('목록 안의 값만 몫이다', () => {
    expect(OWNERS.every(isOwner)).toBe(true)
    for (const value of ['', 'Jinwoo', '진우', 'mom', null, undefined, 1]) expect(isOwner(value)).toBe(false)
  })
})

describe('expenseByOwner', () => {
  it('몫별 지출 합계는 월 요약 지출과 같은 규칙이다(수입·합계 제외 분류는 빼고)', () => {
    const txs = [
      tx({ amount: 12_000, owner: 'jinwoo' }),
      tx({ amount: 30_000, owner: 'jinwoo', categoryId: idOf('expense', '외식') }),
      tx({ amount: 8_000, owner: 'iseo' }),
      tx({ amount: 50_000, owner: 'shared' }),
      // 저축(합계 제외)은 몫과 상관없이 빠진다
      tx({ amount: 500_000, owner: 'jinwoo', categoryId: idOf('expense', '저축') }),
      // 수입은 세지 않는다
      tx({ amount: 3_500_000, owner: 'iseo', type: 'income' }),
    ]
    const byOwner = expenseByOwner(txs, categories)
    expect(byOwner).toEqual({ jinwoo: 42_000, iseo: 8_000, shared: 50_000 })
    // 세 몫을 더하면 월 요약의 지출과 같다
    expect(byOwner.jinwoo + byOwner.iseo + byOwner.shared).toBe(summarize(txs, categories).expense)
  })

  it('지출이 없으면 모두 0이고, 몫이 없는 내역(옛 모양)은 공용으로 센다', () => {
    expect(expenseByOwner([], categories)).toEqual({ jinwoo: 0, iseo: 0, shared: 0 })
    const { owner: _owner, ...legacy } = tx({ amount: 7_000 })
    expect(expenseByOwner([legacy as Transaction], categories)).toEqual({ jinwoo: 0, iseo: 0, shared: 7_000 })
  })
})
