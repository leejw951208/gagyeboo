import { describe, expect, it } from 'vitest'
import type { Owner } from './owner.js'
import type { Allocation, AllocationGroup, MonthEntry } from './types.js'
import { dailyAllowance, groupForEntry, showsDaily, summarizeAllocation } from './allocation.js'

let seq = 0
function entry(
  type: 'income' | 'expense',
  categoryId: string,
  amount: number,
  planned = false,
  owner: Owner = 'shared',
): MonthEntry {
  seq += 1
  return {
    id: `t${seq}`,
    type,
    amount,
    date: '2026-11-10',
    categoryId,
    paymentMethod: null,
    memo: null,
    merchant: null,
    owner,
    createdAt: 'x',
    updatedAt: 'x',
    deletedAt: null,
    recurringRuleId: planned ? 'r1' : null,
    occurrenceDate: planned ? '2026-11-25' : null,
    planned,
  }
}

/** 지출 합계에서 빼는(합계 제외) 분류. 누구 몫과 상관없이 분류로 센다 */
const EXCLUDED: ReadonlySet<string> = new Set(['c-save', 'save', 'invest'])
const summarize = (a: Allocation, es: readonly MonthEntry[]) => summarizeAllocation(a, es, EXCLUDED)

const allocation: Allocation = {
  from: '2026-11',
  groups: [
    { id: 'g-life', name: '생활비', amount: 300, categoryIds: ['c1', 'c2'] },
    { id: 'g-save', name: '저축', amount: 200, categoryIds: ['c-save'] },
  ],
}

describe('항목별 분배', () => {
  it('수입은 기록과 예정 반복 수입을 더한다', () => {
    const s = summarize(allocation, [
      entry('income', 'i1', 100),
      entry('income', 'i1', 200, true),
    ])
    expect(s.income).toBe(300)
  })

  it('항목 실제는 묶인 분류의 기록 지출, 예정 지출은 따로', () => {
    const s = summarize(allocation, [
      entry('expense', 'c1', 50),
      entry('expense', 'c2', 30, true),
    ])
    expect(s.rows[0]).toMatchObject({ actual: 50, planned: 30 })
    expect(s.rows[0].group.id).toBe('g-life')
  })

  it('합계 제외 분류도 묶이면 실제에 들어간다', () => {
    const s = summarize(allocation, [entry('expense', 'c-save', 80)])
    expect(s.rows[1]).toMatchObject({ actual: 80, planned: 0 })
  })

  it('묶지 않은 분류의 기록 지출은 unmapped, 예정 지출은 넣지 않는다', () => {
    const s = summarize(allocation, [
      entry('expense', 'c9', 12),
      entry('expense', 'c9', 99, true),
    ])
    expect(s.unmapped).toBe(12)
    expect(s.rows.every((r) => r.actual === 0)).toBe(true)
  })

  it('안 나눈 돈은 수입에서 계획 합계를 빼고 음수도 된다', () => {
    const s = summarize(allocation, [entry('income', 'i1', 300)])
    expect(s.allocated).toBe(500)
    expect(s.unallocated).toBe(-200)
  })
})

describe('지출을 분배 항목에 넣는 규칙(groupForEntry)', () => {
  // 용돈을 사람별로 나눈 분배: 진우 용돈·이서 용돈은 몫으로, 생활비·저축은 분류로 센다
  const groups: AllocationGroup[] = [
    { id: 'g-life', name: '생활비', amount: 0, categoryIds: ['food', 'life'] },
    { id: 'g-save', name: '저축', amount: 0, categoryIds: ['save'] },
    { id: 'g-jinwoo', name: '진우 용돈', amount: 0, categoryIds: [], owner: 'jinwoo' },
    { id: 'g-iseo', name: '이서 용돈', amount: 0, categoryIds: [], owner: 'iseo' },
  ]
  const idOf = (owner: Owner, categoryId: string, from = groups) =>
    groupForEntry(from, { owner, categoryId }, EXCLUDED)?.id ?? null

  it('진우·이서 몫 지출은 분류와 상관없이 그 사람 항목으로 간다', () => {
    expect(idOf('jinwoo', 'food')).toBe('g-jinwoo')
    expect(idOf('iseo', 'food')).toBe('g-iseo')
    // 다른 항목에 묶인 분류나 어디에도 묶이지 않은 분류도 사람 항목이 먼저다
    expect(idOf('jinwoo', 'life')).toBe('g-jinwoo')
    expect(idOf('iseo', 'nowhere')).toBe('g-iseo')
  })

  it('합계 제외 분류(저축·투자)는 몫과 상관없이 분류를 묶은 항목으로 간다', () => {
    expect(idOf('iseo', 'save')).toBe('g-save')
    expect(idOf('jinwoo', 'save')).toBe('g-save')
    // 어느 항목에도 묶이지 않은 합계 제외 분류는 사람 몫이어도 묶지 않은 지출
    expect(idOf('jinwoo', 'invest')).toBeNull()
  })

  it('공용 지출은 분류를 묶은 항목으로 간다', () => {
    expect(idOf('shared', 'food')).toBe('g-life')
    expect(idOf('shared', 'save')).toBe('g-save')
  })

  it('그 사람의 항목이 없으면 분류로 센다', () => {
    const onlyJinwoo = groups.filter((g) => g.owner !== 'iseo')
    expect(idOf('iseo', 'food', onlyJinwoo)).toBe('g-life')
    expect(idOf('jinwoo', 'food', onlyJinwoo)).toBe('g-jinwoo')
    // 몫 항목이 하나도 없는 예전 분배는 지금처럼 분류로만 센다
    const old = groups.filter((g) => g.owner === undefined)
    expect(idOf('jinwoo', 'food', old)).toBe('g-life')
    expect(idOf('iseo', 'save', old)).toBe('g-save')
  })

  it('사람 항목도, 분류를 묶은 항목도 없으면 묶지 않은 지출(null)', () => {
    expect(idOf('shared', 'nowhere')).toBeNull()
    expect(idOf('jinwoo', 'nowhere', groups.slice(0, 2))).toBeNull()
    expect(idOf('shared', 'food', [])).toBeNull()
  })
})

describe('누구 몫 항목이 있는 분배', () => {
  const split: Allocation = {
    from: '2026-11',
    groups: [
      { id: 'g-life', name: '생활비', amount: 300, categoryIds: ['c1'] },
      { id: 'g-jinwoo', name: '진우 용돈', amount: 100, categoryIds: [], owner: 'jinwoo' },
      { id: 'g-iseo', name: '이서 용돈', amount: 100, categoryIds: [], owner: 'iseo' },
    ],
  }

  it('기록된 지출: 진우·이서 몫은 그 사람 항목, 공용은 분류를 묶은 항목', () => {
    const s = summarize(split, [
      entry('expense', 'c1', 10, false, 'jinwoo'),
      entry('expense', 'c1', 20, false, 'iseo'),
      entry('expense', 'c1', 40, false, 'shared'),
      // 어디에도 묶이지 않은 분류라도 사람 몫이면 그 사람 항목
      entry('expense', 'c9', 5, false, 'jinwoo'),
    ])
    expect(s.rows.map((r) => [r.group.id, r.actual])).toEqual([
      ['g-life', 40],
      ['g-jinwoo', 15],
      ['g-iseo', 20],
    ])
    expect(s.unmapped).toBe(0)
  })

  it('합계 제외 분류는 사람 몫이어도 분류를 묶은 항목으로 센다(이서 몫 저축 → 저축)', () => {
    const withSave: Allocation = {
      ...split,
      groups: [...split.groups, { id: 'g-save', name: '저축', amount: 100, categoryIds: ['c-save'] }],
    }
    const s = summarize(withSave, [
      entry('expense', 'c-save', 60, false, 'iseo'),
      entry('expense', 'c-save', 25, true, 'jinwoo'),
    ])
    expect(s.rows.map((r) => [r.group.id, r.actual, r.planned])).toEqual([
      ['g-life', 0, 0],
      ['g-jinwoo', 0, 0],
      ['g-iseo', 0, 0],
      ['g-save', 60, 25],
    ])
  })

  it('예정 반복 지출도 같은 규칙으로 예정에 넣는다', () => {
    const s = summarize(split, [
      entry('expense', 'c1', 30, true, 'jinwoo'),
      entry('expense', 'c9', 7, true, 'iseo'),
      entry('expense', 'c1', 50, true, 'shared'),
    ])
    expect(s.rows.map((r) => [r.group.id, r.actual, r.planned])).toEqual([
      ['g-life', 0, 50],
      ['g-jinwoo', 0, 30],
      ['g-iseo', 0, 7],
    ])
  })

  it('묶지 않은 지출: 공용이고 분류가 묶이지 않은 기록, 또는 항목이 없는 사람의 묶이지 않은 분류', () => {
    const onlyJinwoo: Allocation = { ...split, groups: split.groups.slice(0, 2) }
    const s = summarize(onlyJinwoo, [
      entry('expense', 'c9', 3, false, 'shared'),
      entry('expense', 'c9', 4, false, 'iseo'),
      // 이서 항목이 없으면 이서 몫도 분류로 센다
      entry('expense', 'c1', 8, false, 'iseo'),
      entry('expense', 'c9', 99, true, 'shared'),
    ])
    expect(s.unmapped).toBe(7)
    expect(s.rows.map((r) => [r.group.id, r.actual])).toEqual([
      ['g-life', 8],
      ['g-jinwoo', 0],
    ])
  })

  it('하루에 써도 되는 금액도 사람 항목의 실제·예정으로 계산한다', () => {
    const december: Allocation = {
      from: '2026-12',
      groups: [{ id: 'g-jinwoo', name: '진우 용돈', amount: 310_000, categoryIds: [], owner: 'jinwoo', daily: true }],
    }
    const [jinwoo] = summarize(december, [
      { ...entry('expense', 'c1', 10_000, false, 'jinwoo'), date: '2026-12-01' },
      { ...entry('expense', 'c2', 31_000, true, 'jinwoo'), date: '2026-12-25' },
      { ...entry('expense', 'c1', 50_000, false, 'iseo'), date: '2026-12-02' },
    ]).rows
    expect(dailyAllowance(jinwoo, '2026-12', '2026-12-04')).toBe(Math.floor(269_000 / 28))
  })
})

describe('하루에 써도 되는 금액', () => {
  const group = (amount: number, over: Partial<AllocationGroup> = {}): AllocationGroup => ({
    id: 'g-life',
    name: '생활비',
    amount,
    categoryIds: ['c1'],
    ...over,
  })
  const row = (amount: number, actual: number, planned = 0) => ({ group: group(amount), actual, planned })

  it('(계획 − 기록된 지출 − 남은 예정 반복 지출) ÷ 오늘 포함 남은 날 수, 원 단위로 내린다', () => {
    // 12월 4일: 4일~31일 28일
    expect(dailyAllowance(row(1_000_000, 300_000, 100_000), '2026-12', '2026-12-04')).toBe(
      Math.floor(600_000 / 28),
    )
    expect(dailyAllowance(row(1_000_000, 300_000, 100_000), '2026-12', '2026-12-04')).toBe(21_428)
  })

  it('오늘이 1일이면 그달 날 수 전체로, 말일이면 하루로 나눈다', () => {
    expect(dailyAllowance(row(310_000, 0), '2026-12', '2026-12-01')).toBe(10_000)
    expect(dailyAllowance(row(280_000, 0), '2027-02', '2027-02-01')).toBe(10_000)
    expect(dailyAllowance(row(300_000, 0), '2026-11', '2026-11-30')).toBe(300_000)
    // 윤년 2월 말일
    expect(dailyAllowance(row(50_000, 20_000), '2028-02', '2028-02-29')).toBe(30_000)
    expect(dailyAllowance(row(290_000, 0), '2028-02', '2028-02-01')).toBe(10_000)
  })

  it('이번 달(오늘이 든 달)이 아니면 보이지 않는다', () => {
    expect(dailyAllowance(row(1_000_000, 0), '2026-11', '2026-12-04')).toBeNull()
    expect(dailyAllowance(row(1_000_000, 0), '2027-01', '2026-12-04')).toBeNull()
    // 해가 다른 같은 달
    expect(dailyAllowance(row(1_000_000, 0), '2025-12', '2026-12-04')).toBeNull()
  })

  it('계획이 없거나, 남은 돈이 0 이하이거나, 하루 1원도 안 되면 보이지 않는다', () => {
    expect(dailyAllowance(row(0, 0), '2026-12', '2026-12-04')).toBeNull()
    expect(dailyAllowance(row(500_000, 500_000), '2026-12', '2026-12-04')).toBeNull()
    expect(dailyAllowance(row(500_000, 600_000), '2026-12', '2026-12-04')).toBeNull()
    // 기록은 계획 안이지만 남은 예정 반복 지출까지 빼면 남는 게 없다
    expect(dailyAllowance(row(500_000, 300_000, 200_000), '2026-12', '2026-12-04')).toBeNull()
    expect(dailyAllowance(row(500_000, 300_000, 250_000), '2026-12', '2026-12-04')).toBeNull()
    // 27원 ÷ 28일 = 0.96… → 0원이라 보이지 않는다
    expect(dailyAllowance(row(27, 0), '2026-12', '2026-12-04')).toBeNull()
    expect(dailyAllowance(row(28, 0), '2026-12', '2026-12-04')).toBe(1)
  })

  it('summarizeAllocation의 줄(실제·예정)을 그대로 받는다', () => {
    const december: Allocation = { from: '2026-12', groups: [group(310_000)] }
    const [life] = summarize(december, [
      { ...entry('expense', 'c1', 10_000), date: '2026-12-01' },
      { ...entry('expense', 'c1', 31_000, true), date: '2026-12-25' },
    ]).rows
    // (310,000 − 10,000 − 31,000) ÷ 28일
    expect(dailyAllowance(life, '2026-12', '2026-12-04')).toBe(Math.floor(269_000 / 28))
  })

  it('하루 금액 보기: 값이 있으면 그 값, 없으면(예전 분배) 이름이 생활비인 항목만 켜진 것으로 본다', () => {
    expect(showsDaily(group(0))).toBe(true)
    expect(showsDaily(group(0, { name: '고정비' }))).toBe(false)
    expect(showsDaily(group(0, { daily: false }))).toBe(false)
    expect(showsDaily(group(0, { name: '여행', daily: true }))).toBe(true)
  })
})
