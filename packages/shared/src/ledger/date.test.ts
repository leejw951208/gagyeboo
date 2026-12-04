import { describe, expect, it } from 'vitest'
import {
  addDays,
  monthEndOf,
  addMonths,
  calendarWeeks,
  dayLabel,
  isValidIsoDate,
  kstStartOfDay,
  monthLabel,
  monthOf,
  msUntilNextKstMidnight,
  todayKST,
} from './date.js'

describe('todayKST', () => {
  it('UTC로는 전날이어도 한국 시간 날짜를 돌려준다', () => {
    // 2026-11-30 00:30 KST = 2026-11-29 15:30 UTC
    expect(todayKST(new Date('2026-11-29T15:30:00Z'))).toBe('2026-11-30')
  })

  it('한국 시간 자정 직전은 그날이다', () => {
    // 2026-11-29 23:59 KST
    expect(todayKST(new Date('2026-11-29T14:59:00Z'))).toBe('2026-11-29')
  })
})

describe('msUntilNextKstMidnight', () => {
  it('한국 시간 다음 자정까지 남은 시간', () => {
    // 2026-11-29 23:59 KST
    expect(msUntilNextKstMidnight(new Date('2026-11-29T14:59:00Z'))).toBe(60_000)
    // 정확히 자정이면 다음 날 자정까지
    expect(msUntilNextKstMidnight(new Date('2026-11-29T15:00:00Z'))).toBe(86_400_000)
  })
})

describe('kstStartOfDay', () => {
  it('그 날짜의 한국 시간 0시(UTC로는 전날 15시)', () => {
    expect(kstStartOfDay('2026-12-03')).toBe(Date.parse('2026-12-02T15:00:00Z'))
    // 달·해의 첫날도 UTC로는 전달·전해다
    expect(kstStartOfDay('2027-01-01')).toBe(Date.parse('2026-12-31T15:00:00Z'))
  })

  it('그 시각의 한국 날짜는 그 날짜다', () => {
    expect(todayKST(new Date(kstStartOfDay('2026-12-03')))).toBe('2026-12-03')
    expect(todayKST(new Date(kstStartOfDay('2026-12-03') - 1))).toBe('2026-12-02')
  })
})

describe('addMonths', () => {
  it('연도를 넘겨 앞뒤로 움직인다', () => {
    expect(addMonths('2026-12', 1)).toBe('2027-01')
    expect(addMonths('2026-01', -1)).toBe('2025-12')
    expect(addMonths('2026-11', 0)).toBe('2026-11')
    expect(addMonths('2026-11', -23)).toBe('2024-12')
  })
})

describe('isValidIsoDate', () => {
  it('없는 날짜는 거른다', () => {
    expect(isValidIsoDate('2026-02-28')).toBe(true)
    expect(isValidIsoDate('2026-02-29')).toBe(false)
    expect(isValidIsoDate('2028-02-29')).toBe(true)
    expect(isValidIsoDate('2026-13-01')).toBe(false)
    expect(isValidIsoDate('2026-1-01')).toBe(false)
  })
})

describe('라벨', () => {
  it('달과 날짜를 한국어로 쓴다', () => {
    expect(monthLabel('2026-03')).toBe('2026년 3월')
    expect(dayLabel('2026-11-28')).toBe('28일 토요일')
    expect(monthOf('2026-11-28')).toBe('2026-11')
  })
})

describe('calendarWeeks', () => {
  it('1일이 일요일인 달은 빈칸 없이 시작한다', () => {
    const weeks = calendarWeeks('2026-11')
    expect(weeks).toHaveLength(5)
    expect(weeks[0]).toEqual([
      '2026-11-01',
      '2026-11-02',
      '2026-11-03',
      '2026-11-04',
      '2026-11-05',
      '2026-11-06',
      '2026-11-07',
    ])
    expect(weeks[4]).toEqual(['2026-11-29', '2026-11-30', null, null, null, null, null])
  })

  it('1일이 토요일이면 앞에 빈칸 6개', () => {
    const weeks = calendarWeeks('2026-08')
    expect(weeks).toHaveLength(6)
    expect(weeks[0]).toEqual([null, null, null, null, null, null, '2026-08-01'])
    expect(weeks.every((w) => w.length === 7)).toBe(true)
  })

  it('2월 말일 뒤는 빈칸', () => {
    const weeks = calendarWeeks('2027-02')
    expect(weeks[0][0]).toBeNull()
    expect(weeks[0][1]).toBe('2027-02-01')
    expect(weeks.at(-1)).toEqual(['2027-02-28', null, null, null, null, null, null])
  })
})

describe('monthEndOf', () => {
  it('그달의 말일로 맞춘다(2월은 윤년이면 29일)', () => {
    expect(monthEndOf('2026-11-05')).toBe('2026-11-30')
    expect(monthEndOf('2026-12-31')).toBe('2026-12-31')
    expect(monthEndOf('2027-02-01')).toBe('2027-02-28')
    expect(monthEndOf('2028-02-10')).toBe('2028-02-29')
  })
})

describe('addDays', () => {
  it('날짜에 날 수를 더하거나 뺀다. 달·해를 넘긴다', () => {
    expect(addDays('2026-12-03', -31)).toBe('2026-11-02')
    expect(addDays('2026-01-15', -31)).toBe('2025-12-15')
    expect(addDays('2026-12-31', 1)).toBe('2027-01-01')
    expect(addDays('2028-03-01', -1)).toBe('2028-02-29')
    expect(addDays('2026-11-29', 0)).toBe('2026-11-29')
  })
})
