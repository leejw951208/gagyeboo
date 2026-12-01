import { describe, expect, it } from 'vitest'
import { recurringNote } from './recurringNote'

const today = '2026-12-01'

describe('recurringNote', () => {
  it('첫 날짜가 오늘 뒤면 예정이라 합계에서 빠진다고 알린다', () => {
    const note = '날짜가 오기 전까지는 예정으로 보이고 합계에서 빠져요'
    expect(recurringNote({ existing: true, anchorDate: '2026-12-20', today, pastCount: 0 })).toBe(note)
    expect(recurringNote({ existing: false, anchorDate: '2026-12-20', today, pastCount: 0 })).toBe(note)
  })

  it('새 내역은 지난 회차를 포함해 바로 기록될 건수를 알린다', () => {
    expect(recurringNote({ existing: false, anchorDate: '2026-10-05', today, pastCount: 2 })).toBe(
      '지난 회차를 포함해 2건이 바로 기록돼요',
    )
  })

  it('이미 적은 내역은 그 내역을 빼고 더 기록될 건수를 알린다', () => {
    expect(recurringNote({ existing: true, anchorDate: '2026-10-05', today, pastCount: 3 })).toBe(
      '지난 회차 2건이 함께 기록돼요',
    )
  })

  it('오늘 날짜이거나 더 기록될 회차가 없으면 알릴 것이 없다', () => {
    expect(recurringNote({ existing: false, anchorDate: today, today, pastCount: 0 })).toBeNull()
    expect(recurringNote({ existing: true, anchorDate: '2026-11-05', today, pastCount: 1 })).toBeNull()
  })
})
