import type { Person } from '@gagyeboo/shared/ledger'
import { describe, expect, it } from 'vitest'
import type { StorageLike } from './localLedger'
import { LAST_OWNER_KEY, readLastOwner, writeLastOwner } from './lastOwner'

// 새 내역의 '누구 몫' 처음 값: 이 기기에서 마지막으로 고른 몫(기기마다 따로, 없거나 못 읽으면 공용)

class MemoryStorage implements StorageLike {
  data = new Map<string, string>()
  getItem(key: string) {
    return this.data.get(key) ?? null
  }
  setItem(key: string, value: string) {
    this.data.set(key, value)
  }
}

/** 읽기·쓰기가 모두 막힌 저장소(사생활 보호 모드 등) */
class BrokenStorage implements StorageLike {
  getItem(): string | null {
    throw new Error('SecurityError')
  }
  setItem() {
    throw new Error('QuotaExceededError')
  }
}

const people: Person[] = [
  { id: 'jinwoo', name: '진우', sortOrder: 0, hiddenMonth: null },
  { id: 'iseo', name: '이서', sortOrder: 1, hiddenMonth: null },
]

describe('마지막으로 고른 몫', () => {
  it('키는 gagyeboo:last-owner이고, 적은 몫을 그대로 읽는다', () => {
    const storage = new MemoryStorage()
    expect(LAST_OWNER_KEY).toBe('gagyeboo:last-owner')
    writeLastOwner(storage, 'iseo')
    expect(storage.getItem(LAST_OWNER_KEY)).toBe('iseo')
    expect(readLastOwner(storage, people)).toBe('iseo')
    writeLastOwner(storage, 'jinwoo')
    expect(readLastOwner(storage, people)).toBe('jinwoo')
  })

  it('없거나 목록 밖 값이면 공용', () => {
    const storage = new MemoryStorage()
    expect(readLastOwner(storage, people)).toBe('shared')
    for (const bad of ['mom', '진우', '"iseo"', '']) {
      storage.setItem(LAST_OWNER_KEY, bad)
      expect(readLastOwner(storage, people), bad).toBe('shared')
    }
  })

  it('목록에서 뺀 사람이면 공용', () => {
    const storage = new MemoryStorage()
    writeLastOwner(storage, 'iseo')
    expect(readLastOwner(storage, [{ ...people[1], hiddenMonth: '2026-12' }])).toBe('shared')
  })

  it('저장소가 없거나 막혀 있어도 오류 없이 공용으로 읽고, 적기는 그냥 넘어간다', () => {
    expect(readLastOwner(null, people)).toBe('shared')
    expect(readLastOwner(new BrokenStorage(), people)).toBe('shared')
    expect(() => writeLastOwner(null, 'iseo')).not.toThrow()
    expect(() => writeLastOwner(new BrokenStorage(), 'iseo')).not.toThrow()
  })
})
