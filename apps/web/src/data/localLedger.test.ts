import { beforeEach, describe, expect, it } from 'vitest'
import { STORAGE_KEY, createLocalLedger, uuidV4, type StorageLike } from './localLedger'
import type { TransactionInput } from './types'

class MemoryStorage implements StorageLike {
  data = new Map<string, string>()
  getItem(key: string) {
    return this.data.get(key) ?? null
  }
  setItem(key: string, value: string) {
    this.data.set(key, value)
  }
}

const lunch: TransactionInput = {
  type: 'expense',
  amount: 12000,
  date: '2026-11-28',
  categoryId: 'expense-2',
  paymentMethod: ' 신한카드 ',
  memo: '  ',
}

describe('createLocalLedger', () => {
  let storage: MemoryStorage
  let clock: number
  let ids: number
  const make = () =>
    createLocalLedger(storage, {
      now: () => new Date(clock++ * 1000),
      newId: () => `id-${++ids}`,
    })

  beforeEach(() => {
    storage = new MemoryStorage()
    clock = 1
    ids = 0
  })

  it('처음 열면 기본 분류를 채운다', async () => {
    const categories = await make().listCategories()
    expect(categories.filter((c) => c.type === 'expense').map((c) => c.name)).toContain('주거·관리비')
    expect(categories.find((c) => c.name === '저축')?.excludeFromTotal).toBe(true)
    expect(storage.getItem(STORAGE_KEY)).not.toBeNull()
  })

  it('추가한 거래를 그 달 목록에서만 돌려주고, 글자는 다듬어 저장한다', async () => {
    const ledger = make()
    const tx = await ledger.createTransaction(lunch)
    expect(tx).toMatchObject({ id: 'id-1', paymentMethod: '신한카드', memo: null, deletedAt: null })
    expect(await ledger.listTransactions('2026-11')).toHaveLength(1)
    expect(await ledger.listTransactions('2026-10')).toHaveLength(0)
    // 다른 인스턴스(다른 탭)에서도 보인다
    expect(await make().listTransactions('2026-11')).toHaveLength(1)
  })

  it('수정하면 내용과 수정 시각이 바뀌고 작성 시각은 그대로다', async () => {
    const ledger = make()
    const tx = await ledger.createTransaction(lunch)
    const updated = await ledger.updateTransaction(tx.id, { ...lunch, amount: 15000, date: '2026-10-31' })
    expect(updated.amount).toBe(15000)
    expect(updated.createdAt).toBe(tx.createdAt)
    expect(updated.updatedAt > tx.updatedAt).toBe(true)
    expect(await ledger.listTransactions('2026-10')).toHaveLength(1)
    expect(await ledger.listTransactions('2026-11')).toHaveLength(0)
  })

  it('삭제하면 휴지통으로 가서 목록과 사용 횟수에서 빠진다', async () => {
    const ledger = make()
    const tx = await ledger.createTransaction(lunch)
    await ledger.deleteTransaction(tx.id)
    expect(await ledger.listTransactions('2026-11')).toHaveLength(0)
    expect(await ledger.categoryUsage()).toEqual({})
    await expect(ledger.updateTransaction(tx.id, lunch)).rejects.toThrow('이미 지워진')
  })

  it('잘못된 입력은 저장하지 않는다', async () => {
    const ledger = make()
    await expect(ledger.createTransaction({ ...lunch, amount: 0 })).rejects.toThrow('금액')
    await expect(ledger.createTransaction({ ...lunch, amount: 10.5 })).rejects.toThrow('금액')
    await expect(ledger.createTransaction({ ...lunch, date: '2026-02-30' })).rejects.toThrow('날짜')
    // 수입 거래에 지출 분류
    await expect(ledger.createTransaction({ ...lunch, type: 'income' })).rejects.toThrow('분류')
    expect(await ledger.listTransactions('2026-11')).toHaveLength(0)
  })

  it('저장된 데이터가 깨져 있으면 원본을 따로 보관하고 새로 시작한다', async () => {
    storage.setItem(STORAGE_KEY, '{not json')
    const ledger = make()
    expect(await ledger.listTransactions('2026-11')).toEqual([])
    const backups = [...storage.data.keys()].filter((k) => k.startsWith(`${STORAGE_KEY}:broken:`))
    expect(backups).toHaveLength(1)
    expect(storage.getItem(backups[0])).toBe('{not json')
  })

  it('자주 쓴 분류와 최근 결제수단을 알려 준다', async () => {
    const ledger = make()
    await ledger.createTransaction(lunch)
    await ledger.createTransaction({ ...lunch, paymentMethod: '현금' })
    await ledger.createTransaction({ ...lunch, categoryId: 'expense-1', paymentMethod: null })
    expect(await ledger.categoryUsage()).toEqual({ 'expense-2': 2, 'expense-1': 1 })
    expect(await ledger.paymentMethods()).toEqual(['현금', '신한카드'])
  })
})

describe('uuidV4', () => {
  it('UUID v4 형식이다', () => {
    expect(uuidV4()).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/)
  })
})
