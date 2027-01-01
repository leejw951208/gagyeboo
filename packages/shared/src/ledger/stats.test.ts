import { describe, expect, it } from 'vitest'
import type { CategoryMap } from './ledger.js'
import { fixedCostRuleIds } from './owner.js'
import { averageExpense, fixedVariable, monthHabits } from './stats.js'
import type { Category, MonthEntry } from './types.js'

// 통계 탭(docs/superpowers/specs/2026-12-04-stats-design.md): 화면이 이미 받은 그달 내역으로 계산하는 순수 함수

const category = (id: string, over: Partial<Category> = {}): Category => ({
  id,
  type: 'expense',
  name: id,
  sortOrder: 0,
  excludeFromTotal: false,
  icon: null,
  color: null,
  monthlyLimit: null,
  ...over,
})

const categories: CategoryMap = new Map(
  [
    category('food'),
    category('phone'),
    category('saving', { excludeFromTotal: true }),
    category('salary', { type: 'income' }),
  ].map((c) => [c.id, c]),
)

let seq = 0
function entry(date: string, amount: number, over: Partial<MonthEntry> = {}): MonthEntry {
  seq += 1
  return {
    id: `t${seq}`,
    type: 'expense',
    amount,
    date,
    categoryId: 'food',
    paymentMethod: null,
    memo: null,
    merchant: null,
    owner: 'shared',
    excludeFromTotal: false,
    recurringRuleId: null,
    occurrenceDate: null,
    createdAt: '2026-11-01T00:00:00.000Z',
    updatedAt: '2026-11-01T00:00:00.000Z',
    deletedAt: null,
    planned: false,
    ...over,
  }
}

describe('살림 습관(monthHabits)', () => {
  const november = [
    entry('2026-11-01', 10_001),
    entry('2026-11-03', 30_000),
    entry('2026-11-03', 5_000),
    entry('2026-11-05', 35_000), // 3일과 같은 금액: 이른 날(3일)이 가장 많이 쓴 날
    entry('2026-11-07', 100_000, { categoryId: 'saving' }), // 합계 제외: 지출이 아니다
    entry('2026-11-08', 3_000_000, { type: 'income', categoryId: 'salary' }),
    entry('2026-11-12', 50_000), // 오늘 뒤에 적어 둔 내역
    entry('2026-11-25', 55_000, { categoryId: 'phone', recurringRuleId: 'r1', planned: true }),
  ]

  it('이번 달이면 1일~오늘을 센다. 오늘 뒤 날짜의 내역과 예정은 세지 않는다', () => {
    expect(monthHabits(november, '2026-11', '2026-11-10', categories)).toEqual({
      days: 10,
      // 2·4·6·7·8·9·10일. 7일은 저축만, 8일은 수입만 있어 지출이 0이다
      noSpendDays: 7,
      // 80,001 ÷ 10일, 원 단위 내림
      dailyAverage: 8_000,
      topDay: { date: '2026-11-03', amount: 35_000 },
      // 1·3·3·5·7·8일(수입·합계 제외 지출 포함, 예정과 오늘 뒤는 빼고)
      recordCount: 6,
    })
  })

  it('지난달이면 그달 전체를 센다', () => {
    const past = november.map((e) => ({ ...e, planned: false }))
    expect(monthHabits(past, '2026-11', '2026-12-04', categories)).toEqual({
      days: 30,
      noSpendDays: 30 - 5, // 1·3·5·12·25일에 썼다
      dailyAverage: Math.floor(185_001 / 30),
      topDay: { date: '2026-11-25', amount: 55_000 },
      recordCount: 8,
    })
  })

  it('앞으로의 달이면 null(아직 오지 않은 달)', () => {
    expect(monthHabits(november, '2026-12', '2026-11-10', categories)).toBeNull()
    expect(monthHabits([], '2027-01', '2026-12-31', categories)).toBeNull()
  })

  it('지출이 없으면 가장 많이 쓴 날은 없고 모든 날이 돈 안 쓴 날이다', () => {
    const onlyIncome = [
      entry('2026-02-10', 3_000_000, { type: 'income', categoryId: 'salary' }),
      entry('2026-02-11', 500_000, { categoryId: 'saving' }),
    ]
    expect(monthHabits(onlyIncome, '2026-02', '2026-12-04', categories)).toEqual({
      days: 28,
      noSpendDays: 28,
      dailyAverage: 0,
      topDay: null,
      recordCount: 2,
    })
  })

  it('그달 밖의 내역은 세지 않는다. 이번 달 1일이면 하루만 센다', () => {
    const mixed = [entry('2026-10-31', 99_000), entry('2026-12-01', 7_000)]
    expect(monthHabits(mixed, '2026-12', '2026-12-01', categories)).toEqual({
      days: 1,
      noSpendDays: 0,
      dailyAverage: 7_000,
      topDay: { date: '2026-12-01', amount: 7_000 },
      recordCount: 1,
    })
  })
})

describe('고정비로 표시한 반복(fixedCostRuleIds)', () => {
  it('표시한 반복만 고정이고, 표시하지 않은 공용 반복(할부)은 변동이다', () => {
    const fixed = fixedCostRuleIds([
      { id: 'rent', fixedCost: true },
      { id: 'installment', fixedCost: false },
    ])
    const entries = [
      entry('2026-12-01', 450_000, { recurringRuleId: 'rent' }),
      entry('2026-12-02', 50_000, { recurringRuleId: 'installment' }),
      entry('2026-12-25', 50_000, { recurringRuleId: 'installment', planned: true }),
    ]
    expect(fixedVariable(entries, fixed, categories)).toEqual({ fixed: 450_000, variable: 50_000, plannedFixed: 0 })
  })
})

describe('고정·변동 지출(fixedVariable)', () => {
  const live = new Set(['rent', 'phone-rule'])

  it('지금 있는 반복에서 온 기록된 지출은 고정, 그 밖은 변동. 남은 예정 반복 지출은 따로 센다', () => {
    const entries = [
      entry('2026-12-01', 450_000, { recurringRuleId: 'rent' }),
      entry('2026-12-02', 12_000),
      entry('2026-12-03', 30_000),
      // 반복 항목이 지워져 연결만 남은 내역은 변동(지금 '반복' 표시 규칙과 같다)
      entry('2026-12-04', 80_000, { recurringRuleId: 'deleted-rule' }),
      entry('2026-12-25', 55_000, { recurringRuleId: 'phone-rule', planned: true }),
    ]
    expect(fixedVariable(entries, live, categories)).toEqual({
      fixed: 450_000,
      variable: 122_000,
      plannedFixed: 55_000,
    })
  })

  it('직접 적은 예정 지출(날짜가 오기 전)은 고정·변동·예정 고정 어디에도 넣지 않는다', () => {
    const entries = [
      entry('2026-12-02', 12_000),
      entry('2026-12-25', 35_800, { planned: true }),
      // 반복 항목이 지워져 연결만 남은 예정 내역도 예정 고정이 아니다
      entry('2026-12-26', 9_000, { recurringRuleId: 'deleted-rule', planned: true }),
    ]
    expect(fixedVariable(entries, live, categories)).toEqual({ fixed: 0, variable: 12_000, plannedFixed: 0 })
  })

  it('진우·이서 몫 반복 지출은 변동이고 그 예정 회차는 예정 고정이 아니다(분배의 고정 줄과 같은 기준). 몫이 없으면 공용', () => {
    const entries = [
      entry('2026-12-01', 450_000, { recurringRuleId: 'rent', owner: 'shared' }),
      entry('2026-12-03', 55_000, { recurringRuleId: 'phone-rule', owner: 'jinwoo' }),
      entry('2026-12-04', 33_000, { recurringRuleId: 'phone-rule', owner: 'iseo' }),
      // 옛 기록처럼 몫이 없는 반복 내역은 공용으로 본다
      entry('2026-12-05', 20_000, { recurringRuleId: 'rent', owner: undefined }),
      entry('2026-12-25', 55_000, { recurringRuleId: 'phone-rule', owner: 'jinwoo', planned: true }),
      entry('2026-12-26', 450_000, { recurringRuleId: 'rent', owner: 'shared', planned: true }),
    ]
    expect(fixedVariable(entries, live, categories)).toEqual({
      fixed: 470_000,
      variable: 88_000,
      plannedFixed: 450_000,
    })
  })

  it('수입과 합계 제외 분류(저축 등)는 고정·변동·예정 어디에도 넣지 않는다', () => {
    const entries = [
      entry('2026-12-01', 1_000_000, { categoryId: 'saving', recurringRuleId: 'rent' }),
      entry('2026-12-26', 1_000_000, { categoryId: 'saving', recurringRuleId: 'rent', planned: true }),
      entry('2026-12-25', 3_500_000, { type: 'income', categoryId: 'salary', recurringRuleId: 'rent' }),
      entry('2026-12-05', 20_000, { categoryId: 'saving' }),
    ]
    expect(fixedVariable(entries, live, categories)).toEqual({ fixed: 0, variable: 0, plannedFixed: 0 })
  })
})

describe('달 평균 지출(averageExpense)', () => {
  const month = (month: string, expense: number) => ({ month, income: 0, expense, excludedExpense: 0 })

  it('지출이 0인 달도 세고, 원 단위 내림', () => {
    expect(
      averageExpense([month('2026-07', 0), month('2026-08', 1_000_000), month('2026-09', 234_001)]),
    ).toBe(411_333)
    expect(averageExpense([month('2026-07', 0)])).toBe(0)
    expect(averageExpense([])).toBe(0)
  })
})
