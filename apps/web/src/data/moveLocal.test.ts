import { freshLedgerState, type LedgerState, type Transaction } from '@gagyeboo/shared/ledger'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { ApiError, CONNECTION_ERROR } from './apiLedger'
import { STORAGE_KEY, localCategoryId } from './localLedger'
import {
  DECLINED_KEY,
  declineMove,
  movedMessage,
  moveLocalRecords,
  recordsToMove,
  type MoveStorage,
} from './moveLocal'

// 옛 기록 옮기기: 이 기기 브라우저 저장소에 남은 장부를 서버로 한 번 옮긴다(배너가 쓰는 순수 함수)

class MemoryStorage implements MoveStorage {
  data = new Map<string, string>()
  getItem(key: string) {
    return this.data.get(key) ?? null
  }
  setItem(key: string, value: string) {
    this.data.set(key, value)
  }
  removeItem(key: string) {
    this.data.delete(key)
  }
}

const tx = (id: string, deletedAt: string | null = null): Transaction => ({
  id,
  type: 'expense',
  amount: 12000,
  date: '2026-11-28',
  categoryId: 'expense-2',
  paymentMethod: null,
  merchant: null,
  owner: 'shared',
  excludeFromTotal: false,
  memo: null,
  recurringRuleId: null,
  occurrenceDate: null,
  createdAt: '2026-11-28T03:00:00.000Z',
  updatedAt: '2026-11-28T03:00:00.000Z',
  deletedAt,
})

const ledgerWith = (patch: Partial<LedgerState>): LedgerState => ({
  ...freshLedgerState(localCategoryId),
  ...patch,
})

const counts = { categories: 21, transactions: 3, recurringRules: 0, allocations: 0 }

describe('옮길 옛 기록 찾기', () => {
  let storage: MemoryStorage
  beforeEach(() => {
    storage = new MemoryStorage()
  })
  const store = (state: unknown) => storage.setItem(STORAGE_KEY, JSON.stringify(state))

  it('저장소에 장부가 없으면 묻지 않는다', () => {
    expect(recordsToMove(storage)).toBeNull()
  })

  it('기본 분류만 있는 장부(써 본 적 없음)는 묻지 않는다', () => {
    store(ledgerWith({}))
    expect(recordsToMove(storage)).toBeNull()
  })

  it('휴지통 내역만 있으면 묻지 않는다', () => {
    store(ledgerWith({ transactions: [tx('a', '2026-11-29T00:00:00.000Z')] }))
    expect(recordsToMove(storage)).toBeNull()
  })

  it('내역이 있으면 휴지통을 뺀 내역 수를 센다', () => {
    store(ledgerWith({ transactions: [tx('a'), tx('b'), tx('c', '2026-11-29T00:00:00.000Z')] }))
    expect(recordsToMove(storage)).toMatchObject({ count: 2 })
  })

  it('반복이나 분배만 있어도 묻는다(내역 수는 0). 예전 모양 분배는 다섯 줄로 바꿔 보낸다', () => {
    store({
      ...ledgerWith({}),
      allocations: [{ from: '2026-11', groups: [{ id: 'g', name: '생활비', amount: 1, categoryIds: [] }] }],
    })
    const found = recordsToMove(storage)
    expect(found).toMatchObject({ count: 0 })
    expect(found?.state.allocations).toEqual([
      {
        from: '2026-11',
        lines: [
          { line: 'shared', amount: 1, daily: true },
          { line: 'jinwoo', amount: 0, daily: false },
          { line: 'iseo', amount: 0, daily: false },
          { line: 'fixed', amount: 0 },
          { line: 'saving', amount: 0 },
        ],
      },
    ])
  })

  it('예전 모양(반복·분배 칸 없음, 숨김 칸, 분류 아이콘·색·한도 칸 없음, 내역 가맹점 칸 없음)도 지금 모양으로 맞춰 읽는다', () => {
    const { recurringRules: _r, allocations: _a, ...old } = ledgerWith({})
    const { recurringRuleId: _id, occurrenceDate: _d, merchant: _m, ...oldTx } = tx('a')
    const oldCategories = old.categories.map(({ icon: _i, color: _c, monthlyLimit: _l, ...c }) => ({
      ...c,
      hidden: false,
    }))
    store({ ...old, categories: oldCategories, transactions: [oldTx] })
    const found = recordsToMove(storage)
    expect(found?.state.recurringRules).toEqual([])
    expect(found?.state.allocations).toEqual([])
    expect(found?.state.transactions[0]).toMatchObject({
      recurringRuleId: null,
      occurrenceDate: null,
      merchant: null,
    })
    expect(found?.state.categories[0]).not.toHaveProperty('hidden')
    // 아이콘·색·한도 칸이 생기기 전의 분류는 기본 모양·한도 없음(null)으로 보낸다
    expect(found?.state.categories[0]).toMatchObject({ icon: null, color: null, monthlyLimit: null })
  })

  it('읽을 수 없는 값이면 묻지 않는다', () => {
    storage.setItem(STORAGE_KEY, '{not json')
    expect(recordsToMove(storage)).toBeNull()
  })

  it('이미 옮기지 않기로 한(409) 기기는 다시 묻지 않는다', () => {
    store(ledgerWith({ transactions: [tx('a')] }))
    storage.setItem(DECLINED_KEY, '1')
    expect(recordsToMove(storage)).toBeNull()
  })
})

describe('옛 기록 옮기기', () => {
  let storage: MemoryStorage
  let raw: string
  beforeEach(() => {
    storage = new MemoryStorage()
    raw = JSON.stringify(ledgerWith({ transactions: [tx('a')] }))
    storage.setItem(STORAGE_KEY, raw)
  })

  it('성공하면 서버가 넣은 개수를 돌려주고, 원래 값을 보관 키로 옮긴 뒤 원래 키를 지운다', async () => {
    const records = recordsToMove(storage)!
    const importState = vi.fn(async () => counts)
    expect(await moveLocalRecords(storage, importState, records, () => 1764500000000)).toEqual({
      kind: 'moved',
      counts,
    })
    expect(importState).toHaveBeenCalledWith(records.state)
    expect(storage.getItem(STORAGE_KEY)).toBeNull()
    expect(storage.getItem(`${STORAGE_KEY}:moved:1764500000000`)).toBe(raw)
    expect(recordsToMove(storage)).toBeNull()
  })

  it('서버에 이미 기록이 있으면(409) 이 기기 기록은 그대로 두고 다시 묻지 않는다', async () => {
    const records = recordsToMove(storage)!
    const importState = vi.fn(async () => {
      throw new ApiError('서버 장부에 이미 기록이 있어 옮길 수 없어요.', 409)
    })
    expect(await moveLocalRecords(storage, importState, records)).toEqual({ kind: 'conflict' })
    expect(storage.getItem(STORAGE_KEY)).toBe(raw)
    expect(storage.getItem(DECLINED_KEY)).not.toBeNull()
    expect(recordsToMove(storage)).toBeNull()
  })

  it('옮긴 뒤 보관하지 못하면(저장 공간 부족) 원래 값을 두고 다시 묻지만 않는다', async () => {
    const records = recordsToMove(storage)!
    const setItem = storage.setItem.bind(storage)
    storage.setItem = (key, value) => {
      if (key.includes(':moved:')) throw new DOMException('exceeded', 'QuotaExceededError')
      setItem(key, value)
    }
    expect(await moveLocalRecords(storage, async () => counts, records)).toEqual({ kind: 'moved', counts })
    expect(storage.getItem(STORAGE_KEY)).toBe(raw)
    expect(recordsToMove(storage)).toBeNull()
  })

  it('서버가 옮길 수 없는 기록이라고 하면(400) 그 문구를 돌려주고 저장소는 건드리지 않는다', async () => {
    const records = recordsToMove(storage)!
    const message = '옮길 수 없는 기록이 있어요. 금액을 확인하세요.'
    const importState = vi.fn(async () => {
      throw new ApiError(message, 400)
    })
    expect(await moveLocalRecords(storage, importState, records)).toEqual({ kind: 'rejected', message })
    expect([...storage.data.keys()]).toEqual([STORAGE_KEY])
    // 닫기 전까지는 다음에 열 때 또 묻는다(닫기는 declineMove)
    expect(recordsToMove(storage)).not.toBeNull()
  })

  it('다른 오류(연결 실패, 서버 오류)는 그대로 던지고 저장소는 건드리지 않는다', async () => {
    const records = recordsToMove(storage)!
    const offline = vi.fn(async () => {
      throw new ApiError(CONNECTION_ERROR, null)
    })
    await expect(moveLocalRecords(storage, offline, records)).rejects.toThrow(CONNECTION_ERROR)
    const broken = vi.fn(async () => {
      throw new ApiError('서버에서 문제가 생겼어요.', 500)
    })
    await expect(moveLocalRecords(storage, broken, records)).rejects.toThrow('서버에서 문제가 생겼어요.')
    expect([...storage.data.keys()]).toEqual([STORAGE_KEY])
    expect(recordsToMove(storage)).not.toBeNull()
  })
})

describe('옮기지 않기로 하기(400 안내의 닫기)', () => {
  it('이 기기 기록은 그대로 두고 다시 묻지 않는다', () => {
    const storage = new MemoryStorage()
    const raw = JSON.stringify(ledgerWith({ transactions: [tx('a')] }))
    storage.setItem(STORAGE_KEY, raw)
    declineMove(storage)
    expect(storage.getItem(STORAGE_KEY)).toBe(raw)
    expect(storage.getItem(DECLINED_KEY)).not.toBeNull()
    expect(recordsToMove(storage)).toBeNull()
  })

  it('적어 두지 못해도(저장 공간 부족) 오류를 내지 않는다', () => {
    const storage = new MemoryStorage()
    storage.setItem = () => {
      throw new DOMException('exceeded', 'QuotaExceededError')
    }
    expect(() => declineMove(storage)).not.toThrow()
  })
})

describe('옮긴 뒤 안내', () => {
  it('배너가 물은 내역 수(휴지통 제외)를 알린다. 서버가 센 수(휴지통 포함)와 다를 수 있다', () => {
    const storage = new MemoryStorage()
    storage.setItem(
      STORAGE_KEY,
      JSON.stringify(ledgerWith({ transactions: [tx('a'), tx('b'), tx('c', '2026-11-29T00:00:00.000Z')] })),
    )
    const records = recordsToMove(storage)!
    expect(movedMessage(records)).toBe('기록을 서버로 옮겼어요. (내역 2건)')
    expect(movedMessage({ count: 0 })).toBe('기록을 서버로 옮겼어요. (내역 0건)')
  })
})
