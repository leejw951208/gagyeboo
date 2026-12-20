import type { CategoryShare, LimitStatus } from '@gagyeboo/shared/ledger'
import { describe, expect, it } from 'vitest'
import { shownLimit, summaryRows } from './categorySummary'

// 통계 '분류별 지출'의 접힌 목록: 상위 3개 + 한도 80% 이상인 분류

const share = (categoryId: string, amount: number, s = 0.1): CategoryShare => ({
  categoryId,
  name: categoryId,
  amount,
  count: 1,
  share: s,
})

const limit = (nearLimit: boolean, exceeded = false): LimitStatus => ({
  limit: 100_000,
  spent: 90_000,
  left: 10_000,
  over: 0,
  ratio: 0.9,
  nearLimit,
  exceeded,
})

const five = [share('a', 500), share('b', 400), share('c', 300), share('d', 200), share('e', 100)]

describe('접힌 분류 목록', () => {
  it('상위 3개만 고르고 더 있으면 hasMore', () => {
    const result = summaryRows(five, [], new Map(), new Map())
    expect(result.rows.map((r) => r.row.categoryId)).toEqual(['a', 'b', 'c'])
    expect(result.rows.every((r) => !r.excluded)).toBe(true)
    expect(result.hasMore).toBe(true)
    expect(result.total).toBe(5)
  })

  it('4위 밖이라도 한도 80% 이상이면 함께', () => {
    const limits = new Map([
      ['d', limit(false)],
      ['e', limit(true, true)],
    ])
    const result = summaryRows(five, [], limits, new Map())
    expect(result.rows.map((r) => r.row.categoryId)).toEqual(['a', 'b', 'c', 'e'])
    expect(result.hasMore).toBe(true)
  })

  it('합계 제외 분류는 한도 80% 이상일 때만, excluded: true로', () => {
    const excluded = [share('saving', 900_000, 0), share('invest', 100_000, 0)]
    const limits = new Map([
      ['saving', limit(false)],
      ['invest', limit(true)],
    ])
    const result = summaryRows(five.slice(0, 2), excluded, new Map(), limits)
    expect(result.rows.map((r) => [r.row.categoryId, r.excluded])).toEqual([
      ['a', false],
      ['b', false],
      ['invest', true],
    ])
    expect(result.hasMore).toBe(true)
    expect(result.total).toBe(4)
  })

  it('세는 분류가 없고 합계 제외만 있으면 rows는 비고 펼칠 수 있다', () => {
    const result = summaryRows([], [share('saving', 1_000_000, 0)], new Map(), new Map())
    expect(result.rows).toEqual([])
    expect(result.hasMore).toBe(true)
    expect(result.total).toBe(1)
  })

  it('접힌 줄의 한도 문구는 80% 이상일 때만(그 아래는 펼쳐야 보인다)', () => {
    expect(shownLimit(undefined)).toBeUndefined()
    expect(shownLimit(limit(false))).toBeUndefined()
    const near = limit(true)
    expect(shownLimit(near)).toBe(near)
    const over = limit(true, true)
    expect(shownLimit(over)).toBe(over)
  })

  it('3개 이하이고 합계 제외도 없으면 hasMore false', () => {
    const result = summaryRows(five.slice(0, 2), [], new Map(), new Map())
    expect(result.rows).toHaveLength(2)
    expect(result.hasMore).toBe(false)
  })

  it('지출 1건 합계 제외 줄은 같은 분류의 세는 줄 한도가 80% 이상이어도 접힌 목록에 끼지 않는다', () => {
    const counted = [share('food', 90_000)]
    const excluded = [share('food', 30_000, 0)]
    const result = summaryRows(counted, excluded, new Map([['food', limit(true)]]), new Map())
    expect(result.rows.map((r) => [r.row.categoryId, r.excluded])).toEqual([['food', false]])
    expect(result.hasMore).toBe(true)
    expect(result.total).toBe(2)
  })
})
