import { describe, expect, it } from 'vitest'
import { entryInputError } from './entryInput'

const ok = { amount: 12_000, hasCategory: true, date: '2026-12-01' }

describe('entryInputError', () => {
  it('다 채웠으면 없다', () => {
    expect(entryInputError(ok)).toBeNull()
  })

  it('금액 → 분류 → 날짜 순서로 빠진 것을 알린다', () => {
    expect(entryInputError({ ...ok, amount: null })).toEqual({ field: 'amount', message: '금액을 입력하세요.' })
    expect(entryInputError({ ...ok, amount: 0 })).toEqual({ field: 'amount', message: '금액을 입력하세요.' })
    expect(entryInputError({ ...ok, hasCategory: false })).toEqual({ field: 'category', message: '카테고리를 고르세요.' })
    expect(entryInputError({ ...ok, date: '' })).toEqual({ field: 'date', message: '날짜를 확인하세요.' })
    expect(entryInputError({ ...ok, date: '2026-02-30' })).toEqual({ field: 'date', message: '날짜를 확인하세요.' })
  })
})
