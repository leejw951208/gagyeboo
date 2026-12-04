import { describe, expect, it } from 'vitest'
import {
  ALERTS_SEEN_KEY,
  alertTimeLabel,
  isNewAlert,
  newAlertCount,
  readSeenAt,
  seenAtOnOpen,
  writeSeenAt,
} from './alerts'

// 앱 안 알림의 읽음(기기마다 마지막으로 연 시각, 브라우저 저장소)과 시각 표시

class MemoryStorage {
  data = new Map<string, string>()
  getItem(key: string) {
    return this.data.get(key) ?? null
  }
  setItem(key: string, value: string) {
    this.data.set(key, value)
  }
}

/** 읽기·쓰기가 모두 막힌 저장소(사파리 개인 정보 보호 모드, 저장 공간 가득 참 등) */
const blocked = {
  getItem(): string | null {
    throw new Error('SecurityError')
  },
  setItem() {
    throw new Error('QuotaExceededError')
  },
}

const alert = (at: string) => ({ at })

describe('마지막으로 알림을 연 시각', () => {
  it('적어 둔 시각을 읽는다', () => {
    const storage = new MemoryStorage()
    writeSeenAt(storage, Date.parse('2026-12-04T00:12:00.000Z'))
    expect(storage.getItem(ALERTS_SEEN_KEY)).toBe('2026-12-04T00:12:00.000Z')
    expect(readSeenAt(storage)).toBe(Date.parse('2026-12-04T00:12:00.000Z'))
  })

  it('처음 쓰는 기기·깨진 값·저장소가 없거나 막혔으면 null(모두 새 알림)', () => {
    expect(readSeenAt(new MemoryStorage())).toBeNull()
    const broken = new MemoryStorage()
    broken.setItem(ALERTS_SEEN_KEY, 'not a date')
    expect(readSeenAt(broken)).toBeNull()
    expect(readSeenAt(null)).toBeNull()
    expect(readSeenAt(blocked)).toBeNull()
  })

  it('적어 두지 못해도 오류를 내지 않는다', () => {
    expect(() => writeSeenAt(blocked, Date.now())).not.toThrow()
    expect(() => writeSeenAt(null, Date.now())).not.toThrow()
  })
})

describe('새 알림', () => {
  const seenAt = Date.parse('2026-12-03T00:00:00.000Z')

  it('연 시각보다 늦은 알림만 새것이다(같은 시각은 읽음)', () => {
    expect(isNewAlert(alert('2026-12-03T00:00:00.001Z'), seenAt)).toBe(true)
    expect(isNewAlert(alert('2026-12-03T00:00:00.000Z'), seenAt)).toBe(false)
    expect(isNewAlert(alert('2026-12-02T23:00:00.000Z'), seenAt)).toBe(false)
  })

  it('연 적이 없으면 모두 새것이다', () => {
    expect(isNewAlert(alert('2026-12-01T00:00:00.000Z'), null)).toBe(true)
  })

  it('새 알림 수', () => {
    const alerts = [
      alert('2026-12-04T00:00:00.000Z'),
      alert('2026-12-03T09:00:00.000Z'),
      alert('2026-12-02T09:00:00.000Z'),
    ]
    expect(newAlertCount(alerts, seenAt)).toBe(2)
    expect(newAlertCount(alerts, null)).toBe(3)
    expect(newAlertCount([], null)).toBe(0)
  })
})

describe('알림을 열 때 적을 시각', () => {
  it('지금. 기기 시계가 서버보다 늦어 지금보다 늦은 알림이 보이면 그 알림 시각(보인 알림은 모두 읽음)', () => {
    const now = Date.parse('2026-12-04T00:00:00.000Z')
    expect(seenAtOnOpen([alert('2026-12-03T00:00:00.000Z')], now)).toBe(now)
    expect(seenAtOnOpen([], now)).toBe(now)
    const ahead = [alert('2026-12-04T00:00:05.000Z'), alert('2026-12-03T00:00:00.000Z')]
    expect(seenAtOnOpen(ahead, now)).toBe(Date.parse('2026-12-04T00:00:05.000Z'))
    expect(newAlertCount(ahead, seenAtOnOpen(ahead, now))).toBe(0)
  })
})

describe('알림 시각 표시(한국 시간)', () => {
  it("오늘이면 '오늘 09:12'", () => {
    // 2026-12-04 09:12 KST
    expect(alertTimeLabel('2026-12-04T00:12:00.000Z', '2026-12-04')).toBe('오늘 09:12')
    // UTC로는 전날 15시지만 한국 시간 오늘 0시
    expect(alertTimeLabel('2026-12-03T15:00:00.000Z', '2026-12-04')).toBe('오늘 00:00')
  })

  it("다른 날이면 '12월 3일 00:00', 올해가 아니면 연도까지", () => {
    expect(alertTimeLabel('2026-12-02T15:00:00.000Z', '2026-12-04')).toBe('12월 3일 00:00')
    expect(alertTimeLabel('2026-11-30T14:59:00.000Z', '2026-12-04')).toBe('11월 30일 23:59')
    expect(alertTimeLabel('2025-12-31T14:50:00.000Z', '2026-01-02')).toBe('2025년 12월 31일 23:50')
  })
})
