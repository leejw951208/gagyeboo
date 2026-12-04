import type { Category } from '@gagyeboo/shared/ledger'
import { describe, expect, it, vi } from 'vitest'
import { ApiError, CONNECTION_ERROR } from './apiLedger'
import type { StorageLike } from './localLedger'
import { OFFLINE_CACHE_KEY, readOfflineCache, withOfflineCache } from './offlineCache'

// 기기에 둔 목록: 서버에 닿지 못해도 기록 시트를 쓸 수 있게 마지막으로 받은 분류·결제수단·자주 쓴 분류를 둔다

class MemoryStorage implements StorageLike {
  data = new Map<string, string>()
  getItem(key: string) {
    return this.data.get(key) ?? null
  }
  setItem(key: string, value: string) {
    this.data.set(key, value)
  }
}

class BrokenStorage implements StorageLike {
  getItem(): string | null {
    throw new Error('SecurityError')
  }
  setItem() {
    throw new Error('QuotaExceededError')
  }
}

const dining: Category = {
  id: 'c-1',
  type: 'expense',
  name: '외식',
  sortOrder: 1,
  excludeFromTotal: false,
  icon: null,
  color: null,
  monthlyLimit: null,
}

const offline = () => Promise.reject(new ApiError(CONNECTION_ERROR, null))

describe('기기에 둔 목록', () => {
  it('받으면 그대로 돌려주고 기기에 둔다. 다시 받으면 덮어쓴다', async () => {
    const storage = new MemoryStorage()
    expect(await withOfflineCache(storage, 'categories', async () => [dining])()).toEqual([dining])
    expect(await withOfflineCache(storage, 'paymentMethods', async () => ['현금'])()).toEqual(['현금'])
    expect(await withOfflineCache(storage, 'usage', async () => ({ 'c-1': 3 }))()).toEqual({ 'c-1': 3 })
    expect(readOfflineCache(storage)).toEqual({
      categories: [dining],
      paymentMethods: ['현금'],
      usage: { 'c-1': 3 },
    })
    await withOfflineCache(storage, 'paymentMethods', async () => ['신한카드', '현금'])()
    expect(readOfflineCache(storage).paymentMethods).toEqual(['신한카드', '현금'])
    expect(JSON.parse(storage.getItem(OFFLINE_CACHE_KEY)!).categories).toEqual([dining])
  })

  it('서버에 닿지 못하면 기기에 둔 것을 돌려준다', async () => {
    const storage = new MemoryStorage()
    await withOfflineCache(storage, 'categories', async () => [dining])()
    await withOfflineCache(storage, 'usage', async () => ({ 'c-1': 3 }))()
    expect(await withOfflineCache(storage, 'categories', offline)()).toEqual([dining])
    expect(await withOfflineCache(storage, 'usage', offline)()).toEqual({ 'c-1': 3 })
  })

  it('한 번도 받은 적 없으면(처음 쓰는 기기) 연결 오류를 그대로 던진다', async () => {
    const storage = new MemoryStorage()
    await expect(withOfflineCache(storage, 'categories', offline)()).rejects.toThrow(CONNECTION_ERROR)
    await withOfflineCache(storage, 'usage', async () => ({}))()
    await expect(withOfflineCache(storage, 'categories', offline)()).rejects.toThrow(CONNECTION_ERROR)
  })

  it('서버가 답한 오류는 기기에 둔 것으로 덮지 않는다', async () => {
    const storage = new MemoryStorage()
    await withOfflineCache(storage, 'categories', async () => [dining])()
    const failing = () => Promise.reject(new ApiError('서버 오류', 500))
    await expect(withOfflineCache(storage, 'categories', failing)()).rejects.toThrow('서버 오류')
  })

  it('깨졌거나 모양이 다른 값은 없는 것으로 본다', async () => {
    const storage = new MemoryStorage()
    storage.setItem(OFFLINE_CACHE_KEY, '{oops')
    expect(readOfflineCache(storage)).toEqual({})
    storage.setItem(OFFLINE_CACHE_KEY, JSON.stringify({ categories: 'x', paymentMethods: [1], usage: [] }))
    expect(readOfflineCache(storage)).toEqual({})
    await expect(withOfflineCache(storage, 'categories', offline)()).rejects.toThrow(CONNECTION_ERROR)
  })

  it('저장소를 못 쓰면(없음·막힘) 서버에서 받은 것만 쓰고 오류를 내지 않는다', async () => {
    for (const storage of [null, new BrokenStorage()]) {
      const load = vi.fn(async () => [dining])
      expect(await withOfflineCache(storage, 'categories', load)()).toEqual([dining])
      expect(readOfflineCache(storage)).toEqual({})
      await expect(withOfflineCache(storage, 'categories', offline)()).rejects.toThrow(CONNECTION_ERROR)
    }
  })
})
