import { freshLedgerState, type TransactionInput } from '@gagyeboo/shared/ledger'
import { beforeEach, describe, expect, it } from 'vitest'
import { STORAGE_KEY, createLocalLedger, localCategoryId, type StorageLike } from './localLedger'

// 장부 규칙 테스트는 공통 패키지(packages/shared/src/ledger/core.test.ts)에 있다.
// 여기는 localStorage 저장소만의 일: 처음 채우기, 예전 데이터 읽기, 깨진 데이터 보관, 저장 공간 부족, 작업 순서

class MemoryStorage implements StorageLike {
  data = new Map<string, string>()
  getItem(key: string) {
    return this.data.get(key) ?? null
  }
  setItem(key: string, value: string) {
    this.data.set(key, value)
  }
}

const defaultCategories = () => freshLedgerState(localCategoryId).categories

const today = '2026-11-29'

const lunch: TransactionInput = {
  type: 'expense',
  amount: 12000,
  date: '2026-11-28',
  categoryId: 'expense-2',
  paymentMethod: ' 신한카드 ',
  memo: '  ',
}

const salary: TransactionInput = {
  type: 'income',
  amount: 3_500_000,
  date: '2026-09-25',
  categoryId: 'income-1',
  paymentMethod: null,
  memo: '월급',
}

describe('localStorage 저장소', () => {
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

  it('처음 열면 기본 분류를 예전과 같은 id(expense-1 …)로 저장해 둔다', async () => {
    const categories = await make().listCategories()
    expect(categories.find((c) => c.name === '외식')?.id).toBe('expense-2')
    expect(categories.find((c) => c.name === '급여')?.id).toBe('income-1')
    expect(JSON.parse(storage.getItem(STORAGE_KEY)!).categories).toEqual(defaultCategories())
  })

  it('저장한 내역은 다른 인스턴스(다른 탭)에서도 보인다', async () => {
    await make().createTransaction(lunch)
    expect(await make().listTransactions('2026-11')).toHaveLength(1)
  })

  it('저장된 데이터가 깨져 있으면 원본을 따로 보관하고 새로 시작한다', async () => {
    storage.setItem(STORAGE_KEY, '{not json')
    const ledger = make()
    expect(await ledger.listTransactions('2026-11')).toEqual([])
    const backups = [...storage.data.keys()].filter((k) => k.startsWith(`${STORAGE_KEY}:broken:`))
    expect(backups).toHaveLength(1)
    expect(storage.getItem(backups[0])).toBe('{not json')
  })

  it('예전 데이터에 새 필드를 채워 읽는다', async () => {
    storage.setItem(
      STORAGE_KEY,
      JSON.stringify({
        version: 1,
        categories: defaultCategories(),
        transactions: [
          {
            id: 'old',
            type: 'expense',
            amount: 1000,
            date: '2026-11-01',
            categoryId: 'expense-1',
            paymentMethod: null,
            memo: null,
            createdAt: 'x',
            updatedAt: 'x',
            deletedAt: null,
          },
        ],
      }),
    )
    const ledger = make()
    expect(await ledger.listRecurringRules()).toEqual([])
    expect((await ledger.listMonthEntries('2026-11', today))[0]).toMatchObject({
      id: 'old',
      recurringRuleId: null,
      occurrenceDate: null,
      planned: false,
    })
  })

  it('예전에 숨긴 분류는 보이게 읽고, 저장할 때 숨김 칸을 지운다', async () => {
    const categories = defaultCategories().map((c) =>
      c.id === 'expense-10' ? { ...c, hidden: true } : c,
    )
    storage.setItem(STORAGE_KEY, JSON.stringify({ version: 1, categories, transactions: [] }))
    const ledger = make()
    const read = (await ledger.listCategories()).find((c) => c.id === 'expense-10')
    expect(read).toBeDefined()
    expect(read).not.toHaveProperty('hidden')
    await ledger.createTransaction(lunch)
    const raw = JSON.parse(storage.getItem(STORAGE_KEY)!)
    expect(raw.categories.some((c: object) => 'hidden' in c)).toBe(false)
  })

  it('반복 항목 칸이 null이어도 장부를 새로 시작하지 않는다', async () => {
    storage.setItem(
      STORAGE_KEY,
      JSON.stringify({ version: 1, categories: defaultCategories(), transactions: [], recurringRules: null }),
    )
    const ledger = createLocalLedger(storage)
    expect(await ledger.listRecurringRules()).toEqual([])
    expect([...storage.data.keys()].some((k) => k.includes(':broken:'))).toBe(false)
  })

  it('예전 데이터는 분배 없이 읽는다', async () => {
    storage.setItem(
      STORAGE_KEY,
      JSON.stringify({ version: 1, categories: defaultCategories(), transactions: [], recurringRules: [] }),
    )
    expect(await make().allocationFor('2026-11')).toEqual({ allocation: null, started: false })
  })

  it('저장 공간이 꽉 차면 알아볼 수 있는 오류를 낸다', async () => {
    const ledger = createLocalLedger(storage)
    await ledger.listCategories() // 처음 상태를 저장해 둔다
    storage.setItem = () => {
      throw new DOMException('exceeded', 'QuotaExceededError')
    }
    await expect(ledger.createTransaction({ ...salary, type: 'income' })).rejects.toThrow(
      '저장 공간이 부족해요',
    )
  })

  it('한 탭에서 동시에 부른 작업도 서로의 저장을 덮어쓰지 않는다', async () => {
    const ledger = make()
    await Promise.all([
      ledger.createTransaction(lunch),
      ledger.createTransaction({ ...lunch, amount: 5000 }),
      ledger.createRecurringRule({ frequency: 'monthly', endMonth: null, transaction: salary }, today),
    ])
    const amounts = (await ledger.listTransactions('2026-11')).map((t) => t.amount)
    expect(amounts.sort((a, b) => a - b)).toEqual([5000, 12000, 3_500_000])
    expect(await ledger.listRecurringRules()).toHaveLength(1)
  })

  it('작업 하나가 실패해도 다음 작업은 돈다', async () => {
    const ledger = make()
    const [failed, saved] = await Promise.allSettled([
      ledger.createTransaction({ ...lunch, amount: 0 }),
      ledger.createTransaction(lunch),
    ])
    expect(failed.status).toBe('rejected')
    expect(saved.status).toBe('fulfilled')
    expect(await ledger.listTransactions('2026-11')).toHaveLength(1)
  })
})
