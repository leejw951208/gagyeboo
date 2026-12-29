import { describe, expect, it } from 'vitest'
import { freshLedgerState } from './core.js'
import { summarize } from './ledger.js'
import {
  allocationLineKeys,
  allocationLineLabel,
  expenseByOwner,
  ownerChoices,
  ownerLabel,
} from './owner.js'
import type { Person, Transaction } from './types.js'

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

const people: Person[] = [
  { id: 'jinwoo', name: '진우', sortOrder: 0, hiddenMonth: null },
  { id: 'iseo', name: '이서', sortOrder: 1, hiddenMonth: '2026-11' },
]

describe('사람 목록과 몫', () => {
  it('이름표는 뺀 사람도 찾고, 없는 사람은 빈 글자다', () => {
    expect(['shared', 'jinwoo', 'iseo', 'mom'].map((o) => ownerLabel(o, people))).toEqual(['공용', '진우', '이서', ''])
  })

  it('새로 고를 때는 뺀 사람이 없고, 이미 그 사람 몫이면 남긴다', () => {
    expect(ownerChoices(people)).toEqual(['shared', 'jinwoo'])
    expect(ownerChoices(people, 'iseo')).toEqual(['shared', 'jinwoo', 'iseo'])
  })

  it('예산 줄은 뺀 달까지만 그 사람 줄이 있다', () => {
    expect(allocationLineKeys(people, '2026-11')).toEqual(['shared', 'jinwoo', 'iseo', 'fixed', 'saving'])
    expect(allocationLineKeys(people, '2026-12')).toEqual(['shared', 'jinwoo', 'fixed', 'saving'])
    expect(allocationLineLabel('fixed', people)).toBe('고정비')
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
    expect(Object.fromEntries(byOwner)).toEqual({ jinwoo: 42_000, iseo: 8_000, shared: 50_000 })
    // 세 몫을 더하면 월 요약의 지출과 같다
    expect([...byOwner.values()].reduce((a, b) => a + b, 0)).toBe(summarize(txs, categories).expense)
  })

  it('지출이 없으면 비어 있고, 몫이 없는 내역(옛 모양)은 공용으로 센다', () => {
    expect(expenseByOwner([], categories).size).toBe(0)
    const { owner: _owner, ...legacy } = tx({ amount: 7_000 })
    expect([...expenseByOwner([legacy as Transaction], categories)]).toEqual([['shared', 7_000]])
  })
})
