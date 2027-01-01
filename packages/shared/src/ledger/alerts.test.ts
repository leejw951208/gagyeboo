import { describe, expect, it } from 'vitest'
import { MONTH_ALERTS_MAX, monthAlerts, type MonthAlertsInput } from './alerts.js'
import { todayKST } from './date.js'
import type { Allocation, Category, MonthEntry, Person, RecurringRule } from './types.js'

const PEOPLE: Person[] = [
  { id: 'jinwoo', name: '진우', sortOrder: 0, hiddenMonth: null },
  { id: 'iseo', name: '이서', sortOrder: 1, hiddenMonth: null },
]

// 앱 안 알림(docs/superpowers/specs/2026-12-04-in-app-alerts-design.md): 이번 달 데이터에서 알림 목록을 계산한다

const TODAY = '2026-12-04'

/** 한국 시간 그 날짜·시각의 ISO 문자열 */
const kst = (date: string, time = '00:00') => new Date(`${date}T${time}:00+09:00`).toISOString()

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

const rule = (
  id: string,
  createdAt = kst('2026-11-01', '09:00'),
  fixedCost = true,
): Pick<RecurringRule, 'id' | 'createdAt' | 'fixedCost'> => ({ id, createdAt, fixedCost })

let seq = 0
/** 그 시각에 저장된 내역. 날짜는 따로 주지 않으면 저장한 날(한국 시간) */
function entry(createdAt: string, over: Partial<MonthEntry> = {}): MonthEntry {
  seq += 1
  return {
    id: `t${seq}`,
    type: 'expense',
    amount: 10_000,
    date: todayKST(new Date(createdAt)),
    categoryId: 'food',
    paymentMethod: null,
    memo: null,
    merchant: null,
    owner: 'shared',
    excludeFromTotal: false,
    recurringRuleId: null,
    occurrenceDate: null,
    createdAt,
    updatedAt: createdAt,
    deletedAt: null,
    planned: false,
    ...over,
  }
}

/** 반복 항목 ruleId의 date 회차가 그 시각에 저장된 내역 */
function occurrence(ruleId: string, date: string, createdAt: string, over: Partial<MonthEntry> = {}) {
  return entry(createdAt, { recurringRuleId: ruleId, occurrenceDate: date, date, ...over })
}

const alerts = (input: Partial<MonthAlertsInput>) =>
  monthAlerts({ entries: [], categories: [], people: PEOPLE, rules: [], allocation: null, today: TODAY, ...input })

describe('반복 자동 기록 알림', () => {
  it('살아 있는 반복 항목의 회차가 그 날짜 0시 이후 저장됐으면 알린다. 시각은 저장 시각', () => {
    const tx = occurrence('r1', '2026-12-03', kst('2026-12-03', '00:00'), {
      memo: '넷플릭스',
      amount: 17_000,
      categoryId: 'sub',
    })
    expect(alerts({ entries: [tx], categories: [category('sub')], rules: [rule('r1')] })).toEqual([
      {
        key: `recorded:${tx.id}`,
        kind: 'recorded',
        at: tx.createdAt,
        message: '넷플릭스 17,000원이 자동으로 기록됐어요',
        categoryId: 'sub',
      },
    ])
  })

  it('메모가 없으면 분류 이름, 분류를 못 찾으면 분류 없음. 수입 회차도 알린다', () => {
    const phone = occurrence('r1', '2026-12-02', kst('2026-12-02', '00:00'), {
      amount: 55_000,
      categoryId: 'phone',
    })
    const salary = occurrence('r2', '2026-12-01', kst('2026-12-01', '00:00'), {
      type: 'income',
      amount: 3_000_000,
      categoryId: 'salary',
    })
    const lost = occurrence('r3', '2026-12-01', kst('2026-12-01', '00:00'), { categoryId: 'gone' })
    const result = alerts({
      entries: [phone, salary, lost],
      categories: [
        category('phone', { name: '통신' }),
        category('salary', { type: 'income', name: '급여' }),
      ],
      rules: [rule('r1'), rule('r2'), rule('r3')],
    })
    expect(result.map((a) => a.message)).toEqual([
      '통신 55,000원이 자동으로 기록됐어요',
      '급여 3,000,000원이 자동으로 기록됐어요',
      '카테고리 없음 10,000원이 자동으로 기록됐어요',
    ])
  })

  it('놓친 회차를 늦게 채웠거나, 지난 날짜로 반복을 만들어 바로 채운 회차도 그 저장 시각으로 알린다', () => {
    // 서버가 멈춰 있다가 4일 9시에 1일 회차를 채움
    const late = occurrence('r1', '2026-12-01', kst('2026-12-04', '09:00'))
    // 4일 9시 12분에 시작일을 2일로 해 반복을 만들어 2일 회차가 바로 채워짐(반복 항목과 같은 시각)
    const made = kst('2026-12-04', '09:12')
    const backfilled = occurrence('r2', '2026-12-02', made)
    const result = alerts({ entries: [late, backfilled], rules: [rule('r1'), rule('r2', made)] })
    expect(result.map((a) => [a.key, a.at])).toEqual([
      [`recorded:${backfilled.id}`, made],
      [`recorded:${late.id}`, kst('2026-12-04', '09:00')],
    ])
  })

  it('회차 날짜 한국 시간 0시보다 먼저 저장된 회차(미리 고쳐 둔 예정 회차)는 자동 기록이 아니다', () => {
    const atMidnight = occurrence('r1', '2026-12-03', kst('2026-12-03', '00:00'))
    const beforeMidnight = new Date(Date.parse(kst('2026-12-03')) - 1).toISOString()
    const justBefore = occurrence('r2', '2026-12-03', beforeMidnight)
    // 10일 회차를 1일 10시에 '이 내역만'으로 미리 고치며 날짜를 1일로 옮김: 그날 0시 뒤지만 회차 날짜(10일) 전이다
    const movedEarly = occurrence('r3', '2026-12-10', kst('2026-12-01', '10:00'), { date: '2026-12-01' })
    const result = alerts({
      entries: [atMidnight, justBefore, movedEarly],
      rules: [rule('r1'), rule('r2'), rule('r3')],
    })
    expect(result.map((a) => a.key)).toEqual([`recorded:${atMidnight.id}`])
  })

  it('일반 내역을 반복으로 바꾼 첫 회차는 자동 기록이 아니다(반복 항목보다 먼저 저장됨)', () => {
    const tx = occurrence('r1', '2026-12-02', kst('2026-12-02', '10:00'))
    expect(alerts({ entries: [tx], rules: [rule('r1', kst('2026-12-03', '08:00'))] })).toEqual([])
  })

  it('지운 반복 항목의 내역·예정·휴지통·다른 달·오늘 뒤 날짜·일반 내역은 알리지 않는다', () => {
    const entries = [
      // 반복 항목이 지워져 연결만 남은 내역
      occurrence('gone', '2026-12-01', kst('2026-12-01')),
      // 예정(날짜가 오기 전, 저장하지 않은 회차)
      occurrence('r1', '2026-12-10', kst('2026-11-01', '09:00'), { planned: true }),
      // 건너뛴 회차
      occurrence('r1', '2026-12-01', kst('2026-12-01'), { deletedAt: kst('2026-12-02', '08:00') }),
      // 지난달 회차
      occurrence('r1', '2026-11-30', kst('2026-11-30')),
      // 오늘 뒤 날짜
      occurrence('r2', '2026-12-05', kst('2026-12-05')),
      // 일반 내역
      entry(kst('2026-12-03', '12:00')),
    ]
    expect(alerts({ entries, rules: [rule('r1'), rule('r2')] })).toEqual([])
  })
})

describe('분류 한도 알림', () => {
  const food = category('food', { name: '식비', monthlyLimit: 100_000 })

  it('저장 시각 순으로 더해 가다 처음 80%·100%에 닿은 내역의 시각, 문구의 지출은 그때까지의 누적', () => {
    // 배열 순서·거래일 순서와 저장 시각 순서가 다르다
    const d = entry(kst('2026-12-04', '08:00'), { amount: 10_000 })
    const b = entry(kst('2026-12-03', '12:00'), { amount: 20_000, date: '2026-12-02' })
    const a = entry(kst('2026-12-01', '09:00'), { amount: 50_000 })
    const c = entry(kst('2026-12-02', '18:00'), { amount: 15_000, date: '2026-12-03' })
    const b2 = entry(kst('2026-12-03', '20:00'), { amount: 5_000 })
    const e = entry(kst('2026-12-04', '09:00'), { amount: 5_000 })
    // a 50,000 → c 65,000 → b 85,000(80%) → b2 90,000(이미 알림) → d 100,000(100%) → e 105,000(이미 알림)
    expect(alerts({ entries: [d, b2, b, a, c, e], categories: [food] })).toEqual([
      {
        key: 'limit:food:full',
        kind: 'full',
        at: d.createdAt,
        message: '식비 한도를 다 썼어요 · 100,000원/100,000원',
        categoryId: null,
      },
      {
        key: 'limit:food:near',
        kind: 'near',
        at: b.createdAt,
        message: '식비 한도의 80%를 썼어요 · 85,000원/100,000원',
        categoryId: null,
      },
    ])
  })

  it('80%는 분류별 지출 화면과 같은 기준(정수로 견줌)이고, 넘으면 넘었어요', () => {
    const entries = [
      entry(kst('2026-12-01', '09:00'), { amount: 79_999 }),
      entry(kst('2026-12-02', '09:00'), { amount: 1 }),
      entry(kst('2026-12-03', '09:00'), { amount: 20_001 }),
    ]
    expect(alerts({ entries, categories: [food] }).map((a) => [a.at, a.message])).toEqual([
      [kst('2026-12-03', '09:00'), '식비 한도를 넘었어요 · 100,001원/100,000원'],
      [kst('2026-12-02', '09:00'), '식비 한도의 80%를 썼어요 · 80,000원/100,000원'],
    ])
  })

  it('한 내역으로 80% 아래에서 100%에 닿으면 100% 알림만 낸다', () => {
    const entries = [
      entry(kst('2026-12-01', '09:00'), { amount: 50_000 }),
      entry(kst('2026-12-02', '09:00'), { amount: 70_000 }),
    ]
    expect(alerts({ entries, categories: [food] }).map((a) => a.message)).toEqual([
      '식비 한도를 넘었어요 · 120,000원/100,000원',
    ])
  })

  it('예정·휴지통·수입·다른 달 내역은 세지 않고, 한도가 없는 분류는 알리지 않는다', () => {
    const entries = [
      occurrence('r1', '2026-12-10', kst('2026-11-01'), { amount: 90_000, planned: true }),
      entry(kst('2026-12-01'), { amount: 90_000, deletedAt: kst('2026-12-02') }),
      entry(kst('2026-12-01'), { amount: 90_000, type: 'income' }),
      entry(kst('2026-11-30'), { amount: 90_000 }),
      entry(kst('2026-12-02'), { amount: 10_000 }),
      entry(kst('2026-12-02'), { amount: 1_000_000, categoryId: 'free' }),
    ]
    expect(alerts({ entries, categories: [food, category('free')], rules: [rule('r1')] })).toEqual([])
  })
})

describe('지출 1건 합계 제외 알림', () => {
  it('분류 한도에도 분배 계획에도 세지 않는다', () => {
    const food = category('food', { name: '식비', monthlyLimit: 100_000 })
    const entries = [
      entry(kst('2026-12-01', '09:00'), { amount: 50_000 }),
      entry(kst('2026-12-02', '09:00'), { amount: 90_000, excludeFromTotal: true }),
    ]
    const allocation: Allocation = {
      from: '2026-12',
      lines: [
        { line: 'shared', amount: 100_000, daily: true },
        { line: 'jinwoo', amount: 0, daily: false },
        { line: 'iseo', amount: 0, daily: false },
        { line: 'fixed', amount: 0 },
        { line: 'saving', amount: 0 },
      ],
    }
    expect(alerts({ entries, categories: [food], allocation })).toEqual([])
  })
})

describe('분배 계획 알림', () => {
  /** 다섯 줄 분배. 하루 금액 보기는 알림과 상관없다 */
  const allocation = (shared: number, jinwoo = 0, iseo = 0, fixed = 0, saving = 0): Allocation => ({
    from: '2026-11',
    lines: [
      { line: 'shared', amount: shared, daily: true },
      { line: 'jinwoo', amount: jinwoo, daily: false },
      { line: 'iseo', amount: iseo, daily: false },
      { line: 'fixed', amount: fixed },
      { line: 'saving', amount: saving },
    ],
  })

  it('공용 줄: 공용 몫 지출을 분류와 상관없이 저장 시각 순으로 더해 80%·100%', () => {
    const entries = [
      entry(kst('2026-12-01', '09:00'), { amount: 100_000, categoryId: 'food' }),
      entry(kst('2026-12-02', '09:00'), { amount: 70_000, categoryId: 'life' }),
      entry(kst('2026-12-03', '09:00'), { amount: 40_000, categoryId: 'food' }),
    ]
    expect(alerts({ entries, allocation: allocation(200_000) })).toEqual([
      {
        key: 'plan:shared:full',
        kind: 'full',
        at: kst('2026-12-03', '09:00'),
        message: '공용 예산을 넘었어요 · 210,000원/200,000원',
        categoryId: null,
      },
      {
        key: 'plan:shared:near',
        kind: 'near',
        at: kst('2026-12-02', '09:00'),
        message: '공용 예산의 80%를 썼어요 · 170,000원/200,000원',
        categoryId: null,
      },
    ])
  })

  it('진우·이서 줄: 그 사람 몫 지출만 센다(분배 칸과 같은 규칙)', () => {
    const entries = [
      // 진우 몫 식비 2건: 80,000원(80%) → 100,000원(다 씀)
      entry(kst('2026-12-01', '09:00'), { amount: 80_000, categoryId: 'food', owner: 'jinwoo' }),
      entry(kst('2026-12-02', '09:00'), { amount: 20_000, categoryId: 'food', owner: 'jinwoo' }),
      // 이서 몫 식비는 이서 줄로: 90,000 = 90%
      entry(kst('2026-12-03', '09:00'), { amount: 90_000, categoryId: 'food', owner: 'iseo' }),
      // 공용 식비는 공용 줄로. 진우·이서 줄에는 들어가지 않는다
      entry(kst('2026-12-04', '09:00'), { amount: 5_000, categoryId: 'food', owner: 'shared' }),
    ]
    const result = alerts({ entries, allocation: allocation(100_000, 100_000, 100_000) })
    expect(result.map((a) => [a.key, a.at, a.message])).toEqual([
      ['plan:iseo:near', kst('2026-12-03', '09:00'), '이서 예산의 80%를 썼어요 · 90,000원/100,000원'],
      ['plan:jinwoo:full', kst('2026-12-02', '09:00'), '진우 예산을 다 썼어요 · 100,000원/100,000원'],
      ['plan:jinwoo:near', kst('2026-12-01', '09:00'), '진우 예산의 80%를 썼어요 · 80,000원/100,000원'],
    ])
  })

  it('합계 제외 분류(저축)는 사람 몫이어도 그 사람 줄에 넣지 않고, 저축·투자 줄은 알림을 내지 않는다', () => {
    const result = alerts({
      entries: [entry(kst('2026-12-01', '09:00'), { amount: 100_000, categoryId: 'save', owner: 'iseo' })],
      categories: [category('save', { excludeFromTotal: true })],
      allocation: allocation(100_000, 100_000, 100_000, 100_000, 100_000),
    })
    expect(result).toEqual([])
  })

  it('공용 반복의 회차는 고정 줄이라 공용 계획에 세지 않고, 고정 줄은 넘어도 알림을 내지 않는다', () => {
    const entries = [
      // 1일 0시에 월세(공용 반복)가 자동 기록: 고정 줄 계획 500,000원을 넘지만 알림이 없다
      occurrence('rent', '2026-12-01', kst('2026-12-01'), { amount: 800_000, categoryId: 'house' }),
      // 반복 항목이 지워져 연결만 남은 공용 내역은 공용 줄로 센다: 80,000 = 80%
      occurrence('gone', '2026-12-02', kst('2026-12-02', '09:00'), { amount: 80_000, categoryId: 'house' }),
      // 진우 몫 반복(통신비)은 진우 줄: 100,000 = 다 씀
      occurrence('phone', '2026-12-03', kst('2026-12-03'), {
        amount: 100_000,
        categoryId: 'phone',
        owner: 'jinwoo',
      }),
    ]
    const result = alerts({
      entries,
      rules: [rule('rent'), rule('phone')],
      allocation: allocation(100_000, 100_000, 0, 500_000),
    })
    expect(result.filter((a) => a.key.startsWith('plan:')).map((a) => [a.key, a.at, a.message])).toEqual([
      ['plan:jinwoo:full', kst('2026-12-03'), '진우 예산을 다 썼어요 · 100,000원/100,000원'],
      ['plan:shared:near', kst('2026-12-02', '09:00'), '공용 예산의 80%를 썼어요 · 80,000원/100,000원'],
    ])
  })

  it('계획이 0인 줄은 건너뛰고, 분배가 없으면 계획 알림이 없다', () => {
    const entries = [entry(kst('2026-12-01'), { amount: 50_000, categoryId: 'fun' })]
    expect(alerts({ entries, allocation: allocation(0) })).toEqual([])
    expect(alerts({ entries, allocation: null })).toEqual([])
  })

  it('예정·휴지통·수입·다른 달 내역은 세지 않는다', () => {
    const entries = [
      occurrence('r1', '2026-12-10', kst('2026-11-01'), { amount: 90_000, planned: true }),
      entry(kst('2026-12-01'), { amount: 90_000, deletedAt: kst('2026-12-02') }),
      entry(kst('2026-12-01'), { amount: 90_000, type: 'income' }),
      entry(kst('2026-11-30'), { amount: 90_000 }),
      entry(kst('2026-12-02'), { amount: 10_000 }),
    ]
    expect(alerts({ entries, rules: [rule('r1')], allocation: allocation(100_000) })).toEqual([])
  })
})

describe('알림 순서와 개수', () => {
  it('시각이 늦은 순서. 같은 시각이면 100% → 80% → 자동 기록 순(그 기록으로 닿았으므로)', () => {
    const phone = category('phone', { name: '통신', monthlyLimit: 100_000 })
    // 1일 0시에 통신비 85,000원이 자동 기록되어 바로 80%, 3일에 15,000원을 더 써서 100%
    const bill = occurrence('r1', '2026-12-01', kst('2026-12-01'), {
      amount: 85_000,
      categoryId: 'phone',
    })
    const extra = entry(kst('2026-12-03', '15:00'), { amount: 15_000, categoryId: 'phone' })
    const result = alerts({ entries: [bill, extra], categories: [phone], rules: [rule('r1')] })
    expect(result.map((a) => [a.kind, a.at])).toEqual([
      ['full', extra.createdAt],
      ['near', bill.createdAt],
      ['recorded', bill.createdAt],
    ])
  })

  it(`최대 ${MONTH_ALERTS_MAX}개, 늦은 것부터`, () => {
    const start = Date.parse(kst('2026-12-01'))
    const entries = Array.from({ length: 60 }, (_, i) =>
      occurrence(`r${i}`, '2026-12-01', new Date(start + i * 60_000).toISOString()),
    )
    const rules = entries.map((e) => rule(e.recurringRuleId!))
    const result = alerts({ entries, rules })
    expect(MONTH_ALERTS_MAX).toBe(50)
    expect(result).toHaveLength(50)
    expect(result[0].key).toBe(`recorded:${entries[59].id}`)
    expect(result[49].key).toBe(`recorded:${entries[10].id}`)
  })
})
