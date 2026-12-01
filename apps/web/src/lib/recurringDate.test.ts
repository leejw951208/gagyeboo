import { describe, expect, it } from 'vitest'
import { recurringDate } from './recurringDate'

describe('recurringDate', () => {
  it('반복이 켜져 있고 매월 말일이면 고른 날짜의 그달 말일', () => {
    expect(recurringDate('2026-11-15', { recurring: true, monthEnd: true })).toBe('2026-11-30')
    expect(recurringDate('2028-02-03', { recurring: true, monthEnd: true })).toBe('2028-02-29')
  })

  it('반복을 끄거나 다른 주기로 바꾸면 고른 날짜 그대로(말일로 바뀐 채 남지 않는다)', () => {
    expect(recurringDate('2026-11-15', { recurring: false, monthEnd: true })).toBe('2026-11-15')
    expect(recurringDate('2026-11-15', { recurring: true, monthEnd: false })).toBe('2026-11-15')
  })

  it('날짜가 비었거나 잘못되면 그대로 둔다', () => {
    expect(recurringDate('', { recurring: true, monthEnd: true })).toBe('')
  })
})
