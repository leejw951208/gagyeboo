import { describe, expect, it } from 'vitest'
import { oneYearBefore } from './date.js'
import {
  endLabel,
  endMonthBefore,
  firstDateError,
  firstOccurrenceAfter,
  isOccurrence,
  occurrenceAt,
  occurrencesBetween,
  periodLabel,
  periodRangeLabel,
  scheduleLabel,
} from './recurring.js'

const monthly = (anchorDate: string, endMonth: string | null = null) => ({
  frequency: 'monthly' as const,
  anchorDate,
  endMonth,
})
const yearly = (anchorDate: string, endMonth: string | null = null) => ({
  frequency: 'yearly' as const,
  anchorDate,
  endMonth,
})

describe('반복 회차', () => {
  it('매월 말일은 30일에 시작해도 31일까지 있는 달엔 31일, 2월은 28·29일', () => {
    const p = { ...monthly('2026-11-30'), monthEnd: true }
    expect([0, 1, 2, 3, 4].map((k) => occurrenceAt(p, k))).toEqual([
      '2026-11-30',
      '2026-12-31',
      '2027-01-31',
      '2027-02-28',
      '2027-03-31',
    ])
    expect(occurrenceAt({ ...monthly('2027-11-30'), monthEnd: true }, 3)).toBe('2028-02-29')
    expect(occurrencesBetween(p, '2026-12-01', '2027-01-31')).toEqual(['2026-12-31', '2027-01-31'])
    expect(isOccurrence(p, '2026-12-31')).toBe(true)
    expect(isOccurrence(p, '2026-12-30')).toBe(false)
    expect(firstOccurrenceAfter(p, '2026-12-01')).toBe('2026-12-31')
  })

  it('매월 말일은 라벨도 말일', () => {
    expect(scheduleLabel({ ...monthly('2026-11-30'), monthEnd: true })).toBe('매월 말일')
    expect(scheduleLabel(monthly('2026-11-30'))).toBe('매월 30일')
  })

  it('매월 31일은 없는 달에 말일, 다음 달엔 다시 31일', () => {
    const p = monthly('2027-01-31')
    expect([0, 1, 2, 3].map((k) => occurrenceAt(p, k))).toEqual([
      '2027-01-31',
      '2027-02-28',
      '2027-03-31',
      '2027-04-30',
    ])
    expect(occurrenceAt(monthly('2028-01-31'), 1)).toBe('2028-02-29')
  })

  it('매년 2월 29일은 평년에 2월 28일', () => {
    expect([0, 1, 4].map((k) => occurrenceAt(yearly('2028-02-29'), k))).toEqual([
      '2028-02-29',
      '2029-02-28',
      '2032-02-29',
    ])
  })

  it('기간 안의 회차를 종료 달까지만 돌려준다', () => {
    expect(occurrencesBetween(monthly('2026-11-25', '2027-01'), '2026-01-01', '2027-12-31')).toEqual([
      '2026-11-25',
      '2026-12-25',
      '2027-01-25',
    ])
    expect(occurrencesBetween(monthly('2026-11-25'), '2026-12-01', '2026-12-31')).toEqual([
      '2026-12-25',
    ])
    expect(occurrencesBetween(monthly('2026-11-25'), '2026-10-01', '2026-10-31')).toEqual([])
    expect(occurrencesBetween(yearly('2026-06-30', '2027-06'), '2026-01-01', '2030-12-31')).toEqual([
      '2026-06-30',
      '2027-06-30',
    ])
    expect(occurrencesBetween(monthly('2026-11-25'), '2035-03-01', '2035-03-31')).toEqual([
      '2035-03-25',
    ])
  })

  it('다음 회차', () => {
    expect(firstOccurrenceAfter(monthly('2026-11-25'), '2026-11-25')).toBe('2026-12-25')
    expect(firstOccurrenceAfter(monthly('2026-11-25'), '2026-11-01')).toBe('2026-11-25')
    expect(firstOccurrenceAfter(monthly('2026-11-25', '2026-12'), '2026-12-25')).toBeNull()
    expect(firstOccurrenceAfter(yearly('2026-06-30'), '2026-11-29')).toBe('2027-06-30')
  })

  it('회차인지', () => {
    expect(isOccurrence(monthly('2027-01-31'), '2027-02-28')).toBe(true)
    expect(isOccurrence(monthly('2027-01-31'), '2027-02-27')).toBe(false)
    expect(isOccurrence(monthly('2026-11-25'), '2026-10-25')).toBe(false)
    expect(isOccurrence(monthly('2026-11-25', '2026-12'), '2027-01-25')).toBe(false)
  })

  it('그 회차 직전 기간으로 끝낼 종료 달', () => {
    expect(endMonthBefore(monthly('2026-11-25'), '2027-02-25')).toBe('2027-01')
    expect(endMonthBefore(yearly('2026-06-30'), '2028-06-30')).toBe('2027-06')
    expect(endMonthBefore(monthly('2026-11-25'), '2026-11-25')).toBeNull()
  })

  it('문구', () => {
    expect(scheduleLabel(monthly('2026-11-25'))).toBe('매월 25일')
    expect(scheduleLabel(yearly('2026-06-30'))).toBe('매년 6월 30일')
    expect(endLabel(monthly('2026-11-25', '2027-03'))).toBe('2027년 3월까지')
    expect(endLabel(yearly('2026-06-30', '2030-06'))).toBe('2030년까지')
    expect(endLabel(monthly('2026-11-25'))).toBeNull()
    expect(periodLabel('monthly', '2027-01')).toBe('2027년 1월')
    expect(periodLabel('yearly', '2027-06')).toBe('2027년')
  })

  it('기간 문구는 시작과 끝이 같으면 하나만 쓴다', () => {
    expect(periodRangeLabel('yearly', '2026-06', '2026-06')).toBe('2026년')
    expect(periodRangeLabel('monthly', '2026-11', '2026-11')).toBe('2026년 11월')
    expect(periodRangeLabel('monthly', '2026-10', '2026-11')).toBe('2026년 10월 ~ 2026년 11월')
    expect(periodRangeLabel('yearly', '2026-06', '2028-06')).toBe('2026년 ~ 2028년')
  })

  it('첫 날짜가 1년보다 이전이면 오류 문구', () => {
    expect(firstDateError('2025-11-28', '2026-11-29')).toBe('첫 날짜는 1년 전까지 고를 수 있어요.')
    expect(firstDateError('2025-11-29', '2026-11-29')).toBeNull()
    expect(firstDateError('2027-01-01', '2026-11-29')).toBeNull()
  })

  it('1년 전 날짜', () => {
    expect(oneYearBefore('2026-11-29')).toBe('2025-11-29')
    expect(oneYearBefore('2028-02-29')).toBe('2027-02-28')
  })
})
