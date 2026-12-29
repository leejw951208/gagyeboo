import { freshLedgerState, type MonthEntry } from '@gagyeboo/shared/ledger'
import { describe, expect, it } from 'vitest'
import { localCategoryId } from '../data/localLedger'
import { entryNote, showsDayTotal } from './ledgerRows'

const categories = new Map(freshLedgerState(localCategoryId).categories.map((c) => [c.id, c]))
const saving = [...categories.values()].find((c) => c.name === '저축')!

const entry = (patch: Partial<MonthEntry> = {}): MonthEntry => ({
  id: 'e',
  type: 'expense',
  amount: 1_000,
  date: '2026-12-25',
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
  planned: false,
  ...patch,
})

describe('목록의 적요', () => {
  it('가맹점과 메모를 잇고, 둘 다 없으면 카테고리 이름', () => {
    expect(entryNote({ merchant: '동네마트', memo: '장보기' }, '식비')).toBe('동네마트 · 장보기')
    expect(entryNote({ merchant: null, memo: '버스' }, '교통')).toBe('버스')
    expect(entryNote({ merchant: null, memo: null }, '식비')).toBe('식비')
  })
})

describe('일별 계를 적는 날', () => {
  it('합계에 드는 지출이 2건 이상일 때만', () => {
    expect(showsDayTotal([entry(), entry()], categories)).toBe(true)
    expect(showsDayTotal([entry()], categories)).toBe(false)
  })

  it('수입·예정·합계에 안 넣는 지출은 세지 않는다', () => {
    const others = [
      entry({ type: 'income', categoryId: 'income-1' }),
      entry({ planned: true }),
      entry({ excludeFromTotal: true }),
      entry({ categoryId: saving.id }),
    ]
    expect(showsDayTotal([entry(), ...others], categories)).toBe(false)
    expect(showsDayTotal([entry(), entry(), ...others], categories)).toBe(true)
  })
})
