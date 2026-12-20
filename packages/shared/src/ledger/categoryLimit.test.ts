import { describe, expect, it } from 'vitest'
import { limitStatus, monthLimitStatuses } from './categoryLimit.js'
import type { Category, MonthEntry } from './types.js'

const category = (id: string, monthlyLimit: number | null, over: Partial<Category> = {}): Category => ({
  id,
  type: 'expense',
  name: id,
  sortOrder: 0,
  excludeFromTotal: false,
  icon: null,
  color: null,
  monthlyLimit,
  ...over,
})

let seq = 0
function entry(
  categoryId: string,
  amount: number,
  { date = '2026-12-10', type = 'expense', planned = false, deletedAt = null }: Partial<MonthEntry> = {},
): MonthEntry {
  seq += 1
  return {
    id: `t${seq}`,
    type,
    amount,
    date,
    categoryId,
    paymentMethod: null,
    memo: null,
    merchant: null,
    owner: 'shared',
    excludeFromTotal: false,
    createdAt: 'x',
    updatedAt: 'x',
    deletedAt,
    recurringRuleId: planned ? 'r1' : null,
    occurrenceDate: planned ? date : null,
    planned,
  }
}

describe('한도 상태', () => {
  it('한도 안: 남은 금액과 비율', () => {
    expect(limitStatus(300_000, 250_000)).toEqual({
      limit: 300_000,
      spent: 250_000,
      left: 50_000,
      over: 0,
      ratio: 250_000 / 300_000,
      nearLimit: true,
      exceeded: false,
    })
    expect(limitStatus(300_000, 0)).toMatchObject({ left: 300_000, over: 0, ratio: 0, nearLimit: false })
  })

  it('80%부터 거의 다 씀으로 본다(경계 포함)', () => {
    expect(limitStatus(100_000, 79_999)).toMatchObject({ nearLimit: false, exceeded: false })
    expect(limitStatus(100_000, 80_000)).toMatchObject({ nearLimit: true, exceeded: false })
    // 나누어떨어지지 않는 한도도 정수로 비교한다(3 × 0.8 = 2.4 → 3원을 써야 80% 이상)
    expect(limitStatus(3, 2)).toMatchObject({ nearLimit: false })
    expect(limitStatus(3, 3)).toMatchObject({ nearLimit: true, exceeded: false })
  })

  it('딱 한도만큼 쓰면 넘은 게 아니다. 남은 금액 0', () => {
    expect(limitStatus(300_000, 300_000)).toMatchObject({
      left: 0,
      over: 0,
      ratio: 1,
      nearLimit: true,
      exceeded: false,
    })
  })

  it('넘으면 넘은 금액을 주고 남은 금액은 0', () => {
    expect(limitStatus(300_000, 320_000)).toMatchObject({
      left: 0,
      over: 20_000,
      ratio: 320_000 / 300_000,
      nearLimit: true,
      exceeded: true,
    })
    expect(limitStatus(1, 2)).toMatchObject({ over: 1, exceeded: true })
  })
})

describe('그 달 분류별 한도 상태', () => {
  const categories = [
    category('food', 300_000, { sortOrder: 1 }),
    category('dining', 100_000, { sortOrder: 0 }),
    category('living', null, { sortOrder: 2 }),
    category('save', 500_000, { sortOrder: 3, excludeFromTotal: true }),
  ]

  it('한도가 있는 분류만, 분류 순서대로. 지출이 없어도 나온다', () => {
    const statuses = monthLimitStatuses(categories, [], '2026-12')
    expect(statuses.map((s) => s.categoryId)).toEqual(['dining', 'food', 'save'])
    expect(statuses[0]).toMatchObject({ limit: 100_000, spent: 0, left: 100_000 })
  })

  it('그 달 기록된 지출만 센다: 예정 반복·휴지통·수입·다른 달은 빼고, 합계 제외 분류도 센다', () => {
    const statuses = monthLimitStatuses(
      categories,
      [
        entry('food', 200_000),
        entry('food', 50_000, { date: '2026-12-31' }),
        entry('food', 40_000, { date: '2026-12-01' }),
        // 아직 날짜가 오지 않은 예정 반복은 기록된 지출이 아니다
        entry('food', 90_000, { date: '2026-12-25', planned: true }),
        entry('food', 70_000, { deletedAt: '2026-12-11T00:00:00.000Z' }),
        entry('food', 60_000, { date: '2026-11-30' }),
        entry('food', 30_000, { date: '2027-01-01' }),
        entry('dining', 120_000),
        entry('save', 500_000),
        entry('living', 999_000),
      ],
      '2026-12',
    )
    const byId = new Map(statuses.map((s) => [s.categoryId, s]))
    expect(byId.get('food')).toMatchObject({ spent: 290_000, left: 10_000, nearLimit: true, exceeded: false })
    expect(byId.get('dining')).toMatchObject({ spent: 120_000, over: 20_000, exceeded: true })
    expect(byId.get('save')).toMatchObject({ spent: 500_000, left: 0, exceeded: false })
    expect(byId.has('living')).toBe(false)
  })

  it('지출 1건 합계 제외 내역은 그 분류 한도에 세지 않는다(합계 제외 분류는 센다)', () => {
    const statuses = monthLimitStatuses(
      categories,
      [
        entry('food', 100_000),
        { ...entry('food', 250_000), excludeFromTotal: true },
        entry('save', 200_000),
        { ...entry('save', 100_000), excludeFromTotal: true },
      ],
      '2026-12',
    )
    const byId = new Map(statuses.map((s) => [s.categoryId, s]))
    expect(byId.get('food')).toMatchObject({ spent: 100_000, nearLimit: false })
    expect(byId.get('save')).toMatchObject({ spent: 200_000 })
  })

  it('수입 분류는 한도가 있어도(잘못 들어온 값) 보지 않는다', () => {
    const income = category('pay', 1_000, { type: 'income' })
    const statuses = monthLimitStatuses([income], [entry('pay', 5_000, { type: 'income' })], '2026-12')
    expect(statuses).toEqual([])
  })
})
