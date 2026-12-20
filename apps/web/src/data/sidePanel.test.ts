import { describe, expect, it } from 'vitest'
import type { StorageLike } from './localLedger'
import { SIDE_PANEL_KEY, readSidePanel, writeSidePanel } from './sidePanel'

// 넓은 화면 오른쪽 열에서 마지막으로 고른 칸(분배·통계). 기기마다 따로, 없거나 못 읽으면 분배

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

describe('오른쪽 열에서 고른 칸', () => {
  it('키는 gagyeboo:side-panel이고 적은 값을 읽는다', () => {
    const storage = new MemoryStorage()
    expect(SIDE_PANEL_KEY).toBe('gagyeboo:side-panel')
    writeSidePanel(storage, 'stats')
    expect(storage.getItem(SIDE_PANEL_KEY)).toBe('stats')
    expect(readSidePanel(storage)).toBe('stats')
    writeSidePanel(storage, 'allocation')
    expect(readSidePanel(storage)).toBe('allocation')
  })

  it('없거나 목록 밖 값이면 분배', () => {
    const storage = new MemoryStorage()
    expect(readSidePanel(storage)).toBe('allocation')
    for (const bad of ['list', '통계', '']) {
      storage.setItem(SIDE_PANEL_KEY, bad)
      expect(readSidePanel(storage), bad).toBe('allocation')
    }
  })

  it('저장소가 없거나 막혀도 오류 없이 분배', () => {
    expect(readSidePanel(null)).toBe('allocation')
    expect(readSidePanel(new BrokenStorage())).toBe('allocation')
    expect(() => writeSidePanel(null, 'stats')).not.toThrow()
    expect(() => writeSidePanel(new BrokenStorage(), 'stats')).not.toThrow()
  })
})
