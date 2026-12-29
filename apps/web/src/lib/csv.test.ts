import { freshLedgerState, type Person, type Transaction } from '@gagyeboo/shared/ledger'
import { describe, expect, it } from 'vitest'
import { localCategoryId } from '../data/localLedger'
import { transactionsToCsv } from './csv'

const categories = new Map(freshLedgerState(localCategoryId).categories.map((c) => [c.id, c]))

const people: Person[] = [
  { id: 'jinwoo', name: '진우', sortOrder: 0, hiddenMonth: null },
  { id: 'iseo', name: '이서', sortOrder: 1, hiddenMonth: null },
]

const base: Omit<Transaction, 'id' | 'amount' | 'date' | 'memo'> = {
  type: 'expense',
  categoryId: 'expense-1',
  paymentMethod: null,
  merchant: null,
  owner: 'shared',
  excludeFromTotal: false,
  createdAt: '',
  updatedAt: '',
  recurringRuleId: null,
  occurrenceDate: null,
  deletedAt: null,
}

describe('transactionsToCsv', () => {
  it('BOM과 머리글을 붙이고 날짜순으로 적는다', () => {
    const csv = transactionsToCsv(
      [
        { ...base, id: 'b', amount: 12000, date: '2026-11-28', memo: '점심, 김밥' },
        { ...base, id: 'a', amount: 3000, date: '2026-11-02', memo: null, paymentMethod: '현금' },
      ],
      categories,
      people,
    )
    expect(csv.startsWith('﻿날짜,구분,카테고리,금액,사람,결제수단,가맹점,메모,지출 합계에 넣지 않음\r\n')).toBe(true)
    expect(csv).toContain('2026-11-02,지출,식비,3000,공용,현금,,,\r\n2026-11-28,지출,식비,12000,공용,,,"점심, 김밥",')
  })

  it('가맹점은 메모 앞 칸에 적는다(없으면 빈칸)', () => {
    const csv = transactionsToCsv(
      [{ ...base, id: 'c', amount: 4500, date: '2026-12-03', memo: '라테', merchant: '스타벅스, 강남점' }],
      categories,
      people,
    )
    expect(csv).toContain('2026-12-03,지출,식비,4500,공용,,"스타벅스, 강남점",라테,\r\n')
  })

  it('사람 칸에 몫의 이름표(진우·이서·공용)를 적는다', () => {
    const csv = transactionsToCsv(
      [
        { ...base, id: 'j', amount: 1000, date: '2026-12-01', memo: null, owner: 'jinwoo' },
        { ...base, id: 'i', amount: 2000, date: '2026-12-02', memo: null, owner: 'iseo' },
        { ...base, id: 's', amount: 3000, date: '2026-12-03', memo: null, owner: 'shared' },
      ],
      categories,
      people,
    )
    expect(csv).toContain(
      '2026-12-01,지출,식비,1000,진우,,,,\r\n2026-12-02,지출,식비,2000,이서,,,,\r\n2026-12-03,지출,식비,3000,공용,,,,\r\n',
    )
  })

  it('수식으로 시작하는 메모는 무력화하고 따옴표는 이중으로 쓴다', () => {
    const csv = transactionsToCsv(
      [{ ...base, id: 'x', amount: 1, date: '2026-11-01', memo: '=HYPERLINK("x")' }],
      categories,
      people,
    )
    expect(csv).toContain(`"'=HYPERLINK(""x"")"`)
  })
})
