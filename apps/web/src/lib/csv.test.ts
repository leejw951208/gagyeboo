import { freshLedgerState, type Transaction } from '@gagyeboo/shared/ledger'
import { describe, expect, it } from 'vitest'
import { localCategoryId } from '../data/localLedger'
import { transactionsToCsv } from './csv'

const categories = new Map(freshLedgerState(localCategoryId).categories.map((c) => [c.id, c]))

const base: Omit<Transaction, 'id' | 'amount' | 'date' | 'memo'> = {
  type: 'expense',
  categoryId: 'expense-1',
  paymentMethod: null,
  merchant: null,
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
    )
    expect(csv.startsWith('﻿날짜,구분,분류,금액,결제수단,가맹점,메모,지출 합계 제외\r\n')).toBe(true)
    expect(csv).toContain('2026-11-02,지출,식비,3000,현금,,,\r\n2026-11-28,지출,식비,12000,,,"점심, 김밥",')
  })

  it('가맹점은 메모 앞 칸에 적는다(없으면 빈칸)', () => {
    const csv = transactionsToCsv(
      [{ ...base, id: 'c', amount: 4500, date: '2026-12-03', memo: '라테', merchant: '스타벅스, 강남점' }],
      categories,
    )
    expect(csv).toContain('2026-12-03,지출,식비,4500,,"스타벅스, 강남점",라테,\r\n')
  })

  it('수식으로 시작하는 메모는 무력화하고 따옴표는 이중으로 쓴다', () => {
    const csv = transactionsToCsv(
      [{ ...base, id: 'x', amount: 1, date: '2026-11-01', memo: '=HYPERLINK("x")' }],
      categories,
    )
    expect(csv).toContain(`"'=HYPERLINK(""x"")"`)
  })
})
