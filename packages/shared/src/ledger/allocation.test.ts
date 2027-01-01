import { describe, expect, it } from 'vitest'
import type { Owner } from './owner.js'
import type { Allocation, AllocationLine, LegacyAllocationGroup, MonthEntry, Person } from './types.js'
import { dailyAllowance, lineForEntry, linesInMonth, readAllocationLines, summarizeAllocation } from './allocation.js'

// 분배는 공용·진우·이서·고정·저축·투자 다섯 줄(docs/superpowers/specs/2026-12-12-allocation-by-owner-design.md,
// docs/superpowers/specs/2026-12-12-allocation-fixed-line-design.md)

let seq = 0
function entry(
  type: 'income' | 'expense',
  categoryId: string,
  amount: number,
  planned = false,
  owner: Owner = 'shared',
  /** 반복 항목 id. 예정은 늘 지금 있는 반복(r1)의 회차다 */
  recurringRuleId: string | null = planned ? 'r1' : null,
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
    excludeFromTotal: false,
    createdAt: 'x',
    updatedAt: 'x',
    deletedAt: null,
    recurringRuleId,
    occurrenceDate: recurringRuleId === null ? null : '2026-11-25',
    planned,
  }
}

/** 지출 합계에서 빼는(합계 제외) 분류. 누구 몫과 상관없이 저축·투자 줄로 센다 */
const EXCLUDED: ReadonlySet<string> = new Set(['save', 'invest'])
/** 고정비로 표시한 반복 항목 id. 'gone'은 지워졌거나 표시하지 않은 반복이라 여기 없다 */
const RULES: ReadonlySet<string> = new Set(['r1', 'rent'])
const summarize = (a: Allocation, es: readonly MonthEntry[]) => summarizeAllocation(a, es, EXCLUDED, RULES)

const lines = (shared: number, jinwoo: number, iseo: number, fixed: number, saving: number): AllocationLine[] => [
  { line: 'shared', amount: shared, daily: true },
  { line: 'jinwoo', amount: jinwoo, daily: false },
  { line: 'iseo', amount: iseo, daily: false },
  { line: 'fixed', amount: fixed },
  { line: 'saving', amount: saving },
]

const allocation: Allocation = { from: '2026-11', lines: lines(300, 100, 100, 150, 200) }

describe('지출을 분배 줄에 넣는 규칙(lineForEntry)', () => {
  const lineOf = (owner: Owner, categoryId: string, recurringRuleId: string | null = null) =>
    lineForEntry({ owner, categoryId, recurringRuleId, excludeFromTotal: false }, EXCLUDED, RULES)

  it('합계 제외 분류가 아닌 일반 지출은 그 지출의 누구 몫 줄로 간다(분류와 상관없이)', () => {
    expect(lineOf('shared', 'food')).toBe('shared')
    expect(lineOf('jinwoo', 'food')).toBe('jinwoo')
    expect(lineOf('iseo', 'food')).toBe('iseo')
    expect(lineOf('iseo', 'anything')).toBe('iseo')
  })

  it('합계 제외 분류(저축·투자)의 지출은 누구 몫·반복과 상관없이 저축·투자 줄로 간다', () => {
    for (const owner of ['shared', 'jinwoo', 'iseo'] as const) {
      expect(lineOf(owner, 'save')).toBe('saving')
      expect(lineOf(owner, 'invest')).toBe('saving')
      // 공용 반복 저축이어도 고정이 아니라 저축·투자
      expect(lineOf(owner, 'save', 'rent')).toBe('saving')
    }
  })

  it('공용 몫이고 지금 있는 반복 항목의 회차면 고정 줄로 간다(분류와 상관없이)', () => {
    expect(lineOf('shared', 'house', 'rent')).toBe('fixed')
    expect(lineOf('shared', 'food', 'r1')).toBe('fixed')
  })

  it('반복 항목이 지워져 연결만 남은 공용 내역은 일반 내역처럼 공용 줄로 간다', () => {
    expect(lineOf('shared', 'house', 'gone')).toBe('shared')
  })

  it('진우·이서 몫 반복(통신비·구독 등)은 그 사람 줄에 남는다', () => {
    expect(lineOf('jinwoo', 'phone', 'rent')).toBe('jinwoo')
    expect(lineOf('iseo', 'phone', 'r1')).toBe('iseo')
  })

  it('몫이 없는 내역은 공용으로 센다(지금 있는 반복의 회차면 고정)', () => {
    const noOwner = undefined as unknown as Owner
    expect(lineForEntry({ owner: noOwner, categoryId: 'food', recurringRuleId: null, excludeFromTotal: false }, EXCLUDED, RULES)).toBe(
      'shared',
    )
    expect(lineForEntry({ owner: noOwner, categoryId: 'food', recurringRuleId: 'rent', excludeFromTotal: false }, EXCLUDED, RULES)).toBe(
      'fixed',
    )
  })

  it('지출 1건 합계 제외는 어느 줄에도 넣지 않는다(합계 제외 분류·반복·누구 몫과 상관없이)', () => {
    for (const [owner, categoryId, ruleId] of [
      ['shared', 'food', null],
      ['jinwoo', 'food', null],
      ['shared', 'phone', 'rent'],
      ['iseo', 'save', null],
    ] as const) {
      expect(lineForEntry({ owner, categoryId, recurringRuleId: ruleId, excludeFromTotal: true }, EXCLUDED, RULES)).toBeNull()
    }
  })

  it('지금 있는 반복이 없으면(빈 목록) 공용 반복 내역도 공용 줄로 간다', () => {
    expect(lineForEntry({ owner: 'shared', categoryId: 'house', recurringRuleId: 'rent', excludeFromTotal: false }, EXCLUDED, new Set())).toBe(
      'shared',
    )
  })
})

describe('분배 칸 집계(summarizeAllocation)', () => {
  it('수입은 기록과 예정 반복 수입을 더한다', () => {
    const s = summarize(allocation, [entry('income', 'pay', 100), entry('income', 'pay', 200, true)])
    expect(s.income).toBe(300)
    expect(s.rows.every((r) => r.actual === 0 && r.planned === 0)).toBe(true)
  })

  it('늘 다섯 줄(공용·진우·이서·고정·저축·투자). 기록된 지출은 실제, 예정 반복 지출은 예정', () => {
    const s = summarize(allocation, [
      entry('expense', 'food', 40, false, 'shared'),
      entry('expense', 'food', 10, false, 'jinwoo'),
      entry('expense', 'life', 5, false, 'jinwoo'),
      entry('expense', 'food', 20, false, 'iseo'),
      entry('expense', 'food', 30, true, 'jinwoo'),
      entry('expense', 'food', 7, true, 'iseo'),
    ])
    expect(s.rows.map((r) => [r.line.line, r.actual, r.planned])).toEqual([
      ['shared', 40, 0],
      ['jinwoo', 15, 30],
      ['iseo', 20, 7],
      ['fixed', 0, 0],
      ['saving', 0, 0],
    ])
  })

  it('공용 몫 반복의 회차는 고정 줄로 센다: 기록된 회차는 실제, 예정 회차는 예정', () => {
    const s = summarize(allocation, [
      entry('expense', 'house', 800, false, 'shared', 'rent'),
      entry('expense', 'house', 50, true, 'shared'),
      entry('expense', 'food', 40, false, 'shared'),
      // 반복이 지워져 연결만 남은 공용 내역은 공용 줄
      entry('expense', 'house', 9, false, 'shared', 'gone'),
      // 진우·이서 몫 반복은 그 사람 줄
      entry('expense', 'phone', 60, false, 'jinwoo', 'rent'),
      entry('expense', 'phone', 30, true, 'iseo'),
      // 합계 제외 분류는 공용 반복이어도 저축·투자 줄
      entry('expense', 'save', 500, false, 'shared', 'rent'),
      entry('expense', 'save', 100, true, 'shared'),
    ])
    expect(s.rows.map((r) => [r.line.line, r.actual, r.planned])).toEqual([
      ['shared', 49, 0],
      ['jinwoo', 60, 0],
      ['iseo', 0, 30],
      ['fixed', 800, 50],
      ['saving', 500, 100],
    ])
  })

  it('합계 제외 분류는 누구 몫과 상관없이 저축·투자 줄로 센다(이서 몫 저축 → 저축·투자)', () => {
    const s = summarize(allocation, [
      entry('expense', 'save', 60, false, 'iseo'),
      entry('expense', 'invest', 15, false, 'shared'),
      entry('expense', 'save', 25, true, 'jinwoo'),
    ])
    expect(s.rows.map((r) => [r.line.line, r.actual, r.planned])).toEqual([
      ['shared', 0, 0],
      ['jinwoo', 0, 0],
      ['iseo', 0, 0],
      ['fixed', 0, 0],
      ['saving', 75, 25],
    ])
  })

  it('지출 1건 합계 제외는 실제·예정 모두 어느 줄에도 세지 않는다', () => {
    const s = summarize(allocation, [
      entry('expense', 'food', 40, false, 'shared'),
      { ...entry('expense', 'food', 30, false, 'jinwoo'), excludeFromTotal: true },
      { ...entry('expense', 'phone', 50, true, 'shared'), excludeFromTotal: true },
      { ...entry('expense', 'save', 70, false, 'iseo'), excludeFromTotal: true },
    ])
    expect(s.rows.map((r) => [r.line.line, r.actual, r.planned])).toEqual([
      ['shared', 40, 0],
      ['jinwoo', 0, 0],
      ['iseo', 0, 0],
      ['fixed', 0, 0],
      ['saving', 0, 0],
    ])
  })

  it('나눈 돈은 다섯 줄 계획의 합, 안 나눈 돈은 수입에서 뺀 것이고 음수도 된다', () => {
    const s = summarize(allocation, [entry('income', 'pay', 500)])
    expect(s.allocated).toBe(850)
    expect(s.unallocated).toBe(-350)
  })
})

describe('예전 분배 읽기(readAllocationLines)', () => {
  // 8080 장부의 12월 분배: 분류를 묶던 항목 + 진우·이서 몫 항목
  const LIFE = ['food', 'dining', 'life']
  const FIXED = ['house', 'phone']
  const legacy: LegacyAllocationGroup[] = [
    { id: 'g1', name: '생활비', amount: 500_000, categoryIds: LIFE, daily: true },
    { id: 'g2', name: '고정비', amount: 810_000, categoryIds: FIXED, daily: false },
    { id: 'g3', name: '저축', amount: 1_500_000, categoryIds: ['save'], daily: false },
    { id: 'g4', name: '투자', amount: 0, categoryIds: ['invest'], daily: false },
    { id: 'g5', name: '진우 용돈', amount: 700_000, categoryIds: [], daily: false, owner: 'jinwoo' },
    { id: 'g6', name: '이서 용돈', amount: 500_000, categoryIds: [], daily: false, owner: 'iseo' },
  ]

  it('8080의 12월 분배 → 공용 131만 · 진우 70만 · 이서 50만 · 고정 0원 · 저축·투자 150만', () => {
    // 예전 고정비 항목도 공용으로 읽는다. 고정 줄은 0원이고 다음 저장 때 사람이 나눈다
    expect(readAllocationLines(legacy, EXCLUDED)).toEqual([
      { line: 'shared', amount: 1_310_000, daily: true },
      { line: 'jinwoo', amount: 700_000, daily: false },
      { line: 'iseo', amount: 500_000, daily: false },
      { line: 'fixed', amount: 0 },
      { line: 'saving', amount: 1_500_000 },
    ])
  })

  it('네 줄로 저장된 분배(고정 줄 전)는 그대로 읽고 고정 줄은 0원으로 채운다', () => {
    const fourLines = [
      { line: 'shared', amount: 1_310_000, daily: true },
      { line: 'jinwoo', amount: 700_000, daily: false },
      { line: 'iseo', amount: 500_000, daily: true },
      { line: 'saving', amount: 1_500_000 },
    ] satisfies AllocationLine[]
    const read = readAllocationLines(fourLines, EXCLUDED)
    expect(read).toEqual([
      { line: 'shared', amount: 1_310_000, daily: true },
      { line: 'jinwoo', amount: 700_000, daily: false },
      { line: 'iseo', amount: 500_000, daily: true },
      { line: 'fixed', amount: 0 },
      { line: 'saving', amount: 1_500_000 },
    ])
    expect(read[3]).not.toHaveProperty('daily')
  })

  it('몫이 진우·이서인 항목은 그 줄로 간다(묶은 분류는 보지 않는다)', () => {
    const groups: LegacyAllocationGroup[] = [
      { id: 'a', name: '진우 저축', amount: 100, categoryIds: ['save'], owner: 'jinwoo' },
      { id: 'b', name: '이서 것', amount: 30, categoryIds: [], owner: 'iseo' },
    ]
    expect(readAllocationLines(groups, EXCLUDED).map((l) => [l.line, l.amount])).toEqual([
      ['shared', 0],
      ['jinwoo', 100],
      ['iseo', 30],
      ['fixed', 0],
      ['saving', 0],
    ])
  })

  it('묶은 분류가 모두 합계 제외 분류면 저축·투자, 섞였거나 묶은 분류가 없으면 공용', () => {
    const groups: LegacyAllocationGroup[] = [
      { id: 'a', name: '저축·투자', amount: 100, categoryIds: ['save', 'invest'] },
      { id: 'b', name: '섞임', amount: 20, categoryIds: ['save', 'food'] },
      { id: 'c', name: '빈 항목', amount: 3, categoryIds: [] },
      // 지운 분류(합계 제외 분류 목록에 없음)만 묶인 항목도 공용
      { id: 'd', name: '옛 카테고리', amount: 4, categoryIds: ['gone'] },
      { id: 'e', name: '용돈', amount: 5, categoryIds: ['pocket'] },
    ]
    expect(readAllocationLines(groups, EXCLUDED).map((l) => [l.line, l.amount])).toEqual([
      ['shared', 32],
      ['fixed', 0],
      ['saving', 100],
    ])
  })

  it('하루 금액 보기: 그 줄의 항목 중 하나라도 켜져 있으면 켠다. 값이 없으면 이름이 생활비일 때 켜진 것', () => {
    const daily = (groups: LegacyAllocationGroup[]) =>
      readAllocationLines(groups, EXCLUDED).map((l) => l.daily ?? null)
    const g = (name: string, over: Partial<LegacyAllocationGroup> = {}): LegacyAllocationGroup => ({
      id: name,
      name,
      amount: 0,
      categoryIds: ['food'],
      ...over,
    })
    // 값이 없는 예전 분배: 생활비만 켜진 것으로 본다
    expect(daily([g('생활비'), g('고정비')])).toEqual([true, null, null])
    expect(daily([g('생활비', { daily: false }), g('고정비')])).toEqual([false, null, null])
    // 공용 줄에 든 항목 중 하나라도 켜져 있으면 켠다
    expect(daily([g('생활비', { daily: false }), g('여행', { daily: true })])).toEqual([true, null, null])
    expect(daily([g('진우', { owner: 'jinwoo', categoryIds: [], daily: true })])).toEqual([false, true, null, null])
    // 저축·투자 줄에는 하루 금액 보기가 없다(켜져 있던 저축 항목이어도)
    const saving = readAllocationLines([g('저축', { categoryIds: ['save'], daily: true })], EXCLUDED)
    expect(saving.map((l) => l.daily ?? null)).toEqual([false, null, null])
    expect(saving[2]).not.toHaveProperty('daily')
  })

  it('고정·저축·투자 줄에는 하루 금액 보기가 없다(저장된 줄에 켜져 있어도)', () => {
    const stored = [
      { line: 'shared', amount: 1, daily: false },
      { line: 'jinwoo', amount: 2, daily: false },
      { line: 'iseo', amount: 3, daily: false },
      { line: 'fixed', amount: 4, daily: true },
      { line: 'saving', amount: 5, daily: true },
    ] satisfies AllocationLine[]
    const read = readAllocationLines(stored, EXCLUDED)
    expect(read.map((l) => [l.line, l.amount])).toEqual([
      ['shared', 1],
      ['jinwoo', 2],
      ['iseo', 3],
      ['fixed', 4],
      ['saving', 5],
    ])
    expect(read[3]).not.toHaveProperty('daily')
    expect(read[4]).not.toHaveProperty('daily')
  })

  it('항목이 없는 예전 분배는 공용·고정·저축·투자만 0원, 하루 금액 보기는 모두 꺼짐', () => {
    expect(readAllocationLines([], EXCLUDED)).toEqual([
      { line: 'shared', amount: 0, daily: false },
      { line: 'fixed', amount: 0 },
      { line: 'saving', amount: 0 },
    ])
  })

  it('합계 제외 분류만 묶인 항목뿐인 분배는 저축·투자 줄에만 금액이 있다', () => {
    const groups: LegacyAllocationGroup[] = [
      { id: 'a', name: '저축', amount: 300, categoryIds: ['save'] },
      { id: 'b', name: '투자', amount: 200, categoryIds: ['invest'] },
    ]
    expect(readAllocationLines(groups, EXCLUDED)).toEqual([
      { line: 'shared', amount: 0, daily: false },
      { line: 'fixed', amount: 0 },
      { line: 'saving', amount: 500 },
    ])
  })

  it('지금 모양(다섯 줄)은 그대로 읽는다', () => {
    const current = lines(1, 2, 3, 4, 5)
    expect(readAllocationLines(current, EXCLUDED)).toEqual(current)
    expect(readAllocationLines(current, new Set())).toEqual(current)
  })
})

describe('그 달의 사람에 맞추기(linesInMonth)', () => {
  const people: Person[] = [
    { id: 'jinwoo', name: '진우', sortOrder: 0, hiddenMonth: null },
    { id: 'iseo', name: '이서', sortOrder: 1, hiddenMonth: '2026-11' },
    { id: 'kid', name: '하루', sortOrder: 2, hiddenMonth: null },
  ]

  it('새로 더한 사람은 0원 줄이 생기고, 뺀 사람은 뺀 달까지만 줄이 있다', () => {
    const amounts = (month: string) => linesInMonth(lines(1, 2, 3, 4, 5), people, month).map((l) => [l.line, l.amount])
    expect(amounts('2026-11')).toEqual([['shared', 1], ['jinwoo', 2], ['iseo', 3], ['kid', 0], ['fixed', 4], ['saving', 5]])
    expect(amounts('2026-12')).toEqual([['shared', 1], ['jinwoo', 2], ['kid', 0], ['fixed', 4], ['saving', 5]])
  })

  it('예산 줄이 없는 사람의 지출도 빠뜨리지 않고 고정 줄 앞에 센다', () => {
    const allocation = { from: '2026-12', lines: linesInMonth(lines(1, 2, 3, 4, 5), people, '2026-12') }
    const { rows, allocated } = summarizeAllocation(allocation, [entry('expense', 'food', 70, false, 'iseo')], EXCLUDED, new Set())
    expect(rows.map((r) => [r.line.line, r.actual])).toEqual([['shared', 0], ['jinwoo', 0], ['kid', 0], ['iseo', 70], ['fixed', 0], ['saving', 0]])
    expect(allocated).toBe(12)
  })
})

describe('하루에 써도 되는 금액', () => {
  const line = (amount: number, daily = true): AllocationLine => ({ line: 'shared', amount, daily })
  const row = (amount: number, actual: number, planned = 0) => ({ line: line(amount), actual, planned })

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

  it('하루 금액 보기를 끈 줄과 고정·저축·투자 줄은 보이지 않는다', () => {
    expect(dailyAllowance({ line: line(310_000, false), actual: 0, planned: 0 }, '2026-12', '2026-12-01')).toBeNull()
    const fixed: AllocationLine = { line: 'fixed', amount: 310_000 }
    expect(dailyAllowance({ line: fixed, actual: 0, planned: 0 }, '2026-12', '2026-12-01')).toBeNull()
    const saving: AllocationLine = { line: 'saving', amount: 310_000 }
    expect(dailyAllowance({ line: saving, actual: 0, planned: 0 }, '2026-12', '2026-12-01')).toBeNull()
  })

  it('summarizeAllocation의 줄(실제·예정)을 그대로 받는다. 줄마다 그 줄의 지출로 계산한다', () => {
    const december: Allocation = {
      from: '2026-12',
      lines: [
        { line: 'shared', amount: 310_000, daily: true },
        { line: 'jinwoo', amount: 310_000, daily: true },
        { line: 'iseo', amount: 310_000, daily: false },
        { line: 'fixed', amount: 310_000 },
        { line: 'saving', amount: 310_000 },
      ],
    }
    const [shared, jinwoo, iseo, fixed, saving] = summarize(december, [
      { ...entry('expense', 'food', 10_000, false, 'shared'), date: '2026-12-01' },
      // 공용 반복(월세)의 기록·예정 회차는 고정 줄이라 공용의 하루 금액에서 빼지 않는다
      { ...entry('expense', 'house', 100_000, false, 'shared', 'rent'), date: '2026-12-01' },
      { ...entry('expense', 'house', 31_000, true, 'shared'), date: '2026-12-25' },
      { ...entry('expense', 'food', 50_000, false, 'jinwoo'), date: '2026-12-02' },
      // 진우 몫 반복의 예정 회차는 진우 줄이라 미리 뺀다
      { ...entry('expense', 'phone', 20_000, true, 'jinwoo'), date: '2026-12-20' },
      { ...entry('expense', 'save', 100_000, false, 'jinwoo'), date: '2026-12-02' },
    ]).rows
    // 공용: (310,000 − 10,000) ÷ 28일
    expect(dailyAllowance(shared, '2026-12', '2026-12-04')).toBe(Math.floor(300_000 / 28))
    // 진우: (310,000 − 50,000 − 예정 20,000) ÷ 28일. 진우 몫 저축은 저축·투자 줄이라 빼지 않는다
    expect(dailyAllowance(jinwoo, '2026-12', '2026-12-04')).toBe(Math.floor(240_000 / 28))
    expect(dailyAllowance(iseo, '2026-12', '2026-12-04')).toBeNull()
    expect([fixed.actual, fixed.planned]).toEqual([100_000, 31_000])
    expect(dailyAllowance(fixed, '2026-12', '2026-12-04')).toBeNull()
    expect(dailyAllowance(saving, '2026-12', '2026-12-04')).toBeNull()
  })
})
