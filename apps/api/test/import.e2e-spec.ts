import type { INestApplication } from '@nestjs/common'
import { allocations, transactions } from '@gagyeboo/shared'
import {
  freshLedgerState,
  type Category,
  type LedgerState,
  type LegacyAllocationGroup,
  type MonthAllocation,
  type MonthEntry,
  type RecurringRule,
  type Transaction,
} from '@gagyeboo/shared/ledger'
import request from 'supertest'
import type { Database } from '../src/db/db.module.js'
import type { Clock } from '../src/ledger/clock.js'
import { createTestApp, resetDb } from './app.js'

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/
const CONFLICT = '서버 장부에 이미 기록이 있어 옮길 수 없어요.'
const stamp = (day: number) => new Date(Date.UTC(2026, 9, day)).toISOString()

/** 옛 브라우저 저장소의 장부. 분배는 예전 모양(분류를 묶던 항목)이다 */
type OldLedger = Omit<LedgerState, 'allocations'> & {
  allocations: { from: string; groups: LegacyAllocationGroup[] }[]
}

/** 화면 저장소의 기본 분류 id('expense-1')와 화면이 만든 다른 id를 그대로 둔 옛 장부 */
function oldLedger(): OldLedger {
  const state: OldLedger = { ...freshLedgerState((type, index) => `${type}-${index + 1}`), allocations: [] }
  state.categories.push({
    id: 'cat-pet',
    type: 'expense',
    name: '반려동물',
    sortOrder: 13,
    excludeFromTotal: false,
    // 고른 표시 글자·색·한도도 그대로 옮긴다
    icon: '려',
    color: 'teal',
    monthlyLimit: 50_000,
  })
  // 작성 시각이 모두 달라야 목록 순서(작성 순)가 정해진다
  let day = 0
  const tx = (
    id: string,
    fields: Partial<Transaction> & Pick<Transaction, 'type' | 'amount' | 'date' | 'categoryId'>,
  ): Transaction => ({
    paymentMethod: null,
    merchant: null,
    owner: 'shared',
    excludeFromTotal: false,
    memo: null,
    recurringRuleId: null,
    occurrenceDate: null,
    createdAt: stamp(++day),
    updatedAt: stamp(day + 10),
    deletedAt: null,
    ...fields,
    id,
  })
  // 월세: 9·10월 두 회차로 끝난 반복. 10월부터 금액·분류가 바뀐 이력이 있다.
  // 옛 브라우저 저장소에는 말일 여부(monthEnd)·이력의 몫(owner) 칸이 없어 일부러 빼 둔다
  state.recurringRules.push({
    id: 'rule-rent',
    frequency: 'monthly',
    anchorDate: '2026-09-25',
    endMonth: '2026-10',
    values: [
      {
        from: '2026-09-25',
        type: 'expense',
        amount: 500_000,
        categoryId: 'expense-5',
        paymentMethod: null,
        memo: '월세',
      },
      {
        from: '2026-10-25',
        type: 'expense',
        amount: 550_000,
        categoryId: 'cat-pet',
        paymentMethod: null,
        memo: '월세',
      },
    ],
    createdAt: stamp(1),
    updatedAt: stamp(3),
  } as RecurringRule)
  state.transactions.push(
    // 서버에 붙기 전에는 가맹점·몫이 없었지만, 있으면 그대로 옮긴다
    tx('tx-lunch', {
      type: 'expense',
      amount: 12_000,
      date: '2026-11-03',
      categoryId: 'expense-2',
      paymentMethod: '신한카드',
      merchant: '스타벅스',
      owner: 'iseo',
    }),
    tx('tx-trashed', {
      type: 'expense',
      amount: 3_000,
      date: '2026-11-04',
      categoryId: 'expense-1',
      deletedAt: stamp(20),
    }),
    tx('tx-salary', { type: 'income', amount: 3_000_000, date: '2026-11-25', categoryId: 'income-1' }),
    tx('tx-rent-1', {
      type: 'expense',
      amount: 500_000,
      date: '2026-09-25',
      categoryId: 'expense-5',
      memo: '월세',
      recurringRuleId: 'rule-rent',
      occurrenceDate: '2026-09-25',
    }),
    tx('tx-rent-2', {
      type: 'expense',
      amount: 550_000,
      date: '2026-10-25',
      categoryId: 'cat-pet',
      memo: '월세',
      recurringRuleId: 'rule-rent',
      occurrenceDate: '2026-10-25',
    }),
  )
  state.allocations.push(
    {
      from: '2026-10',
      groups: [
        { id: 'g-living', name: '생활비', amount: 1_000_000, categoryIds: ['expense-1', 'expense-2'] },
        { id: 'g-fixed', name: '고정비', amount: 500_000, categoryIds: ['expense-5'] },
      ],
    },
    {
      from: '2026-11',
      groups: [
        {
          id: 'g-living',
          name: '생활비',
          amount: 1_200_000,
          categoryIds: ['expense-1', 'expense-2', 'cat-pet'],
        },
        // 하루 금액 보기를 켠 항목(나머지 항목은 칸이 없는 예전 분배)
        { id: 'g-fixed', name: '고정비', amount: 500_000, categoryIds: ['expense-5'], daily: true },
        // 저축(합계 제외 분류)만 묶은 항목, 진우 몫 항목
        { id: 'g-save', name: '저축', amount: 300_000, categoryIds: ['expense-12'] },
        { id: 'g-jinwoo', name: '진우 용돈', amount: 200_000, categoryIds: [], owner: 'jinwoo' },
      ],
    },
  )
  return state
}

describe('옛 기록 가져오기 API', () => {
  let app: INestApplication
  let db: Database
  const clock: Clock = {
    today: () => '2026-11-29',
    now: () => new Date('2026-11-29T03:00:00Z'),
  }
  const http = () => request(app.getHttpServer())

  beforeAll(async () => {
    ;({ app, db } = await createTestApp({ clock }))
  })

  beforeEach(async () => {
    await resetDb(db)
  })

  afterAll(async () => {
    await app.close()
  })

  const categories = async (): Promise<Category[]> => (await http().get('/api/categories').expect(200)).body
  const entries = async (month: string): Promise<MonthEntry[]> =>
    (await http().get('/api/entries').query({ month }).expect(200)).body
  const allocation = async (month: string): Promise<MonthAllocation> =>
    (await http().get(`/api/allocations/${month}`).expect(200)).body

  it('빈 서버에 옛 장부를 옮긴다. 모든 id가 새 uuid로 바뀌고 참조는 그대로 이어진다', async () => {
    const local = oldLedger()
    const res = await http().post('/api/import').send(local).expect(201)
    expect(res.body).toEqual({ categories: 18, transactions: 5, recurringRules: 1, allocations: 2 })

    // 분류는 옛 것으로 통째로 바뀐다(이름·순서·합계 제외 그대로, id만 새 uuid). 목록은 지출 먼저
    const list = await categories()
    const expenseFirst = (a: Category, b: Category) =>
      (a.type === 'income' ? 1 : 0) - (b.type === 'income' ? 1 : 0) || a.sortOrder - b.sortOrder
    expect(list.map(({ id: _id, ...c }) => c)).toEqual(
      [...local.categories].sort(expenseFirst).map(({ id: _id, ...c }) => c),
    )
    expect(list.every((c) => UUID.test(c.id))).toBe(true)
    const id = (name: string, type: Category['type'] = 'expense') =>
      list.find((c) => c.name === name && c.type === type)!.id

    const [rule]: RecurringRule[] = (await http().get('/api/recurring-rules').expect(200)).body
    expect(rule).toEqual({
      ...local.recurringRules[0],
      id: expect.stringMatching(UUID),
      // 옛 브라우저 저장소에는 말일 여부 칸이 없다. 말일 반복이 아닌 것으로 옮긴다
      monthEnd: false,
      // 고정비 표시 칸도 없다. 표시하지 않은 것으로 옮긴다
      fixedCost: false,
      skippedDates: [],
      // 이력의 몫·합계 제외 칸도 없다. 공용·합계에 넣음으로 옮긴다
      values: [
        { ...local.recurringRules[0].values[0], categoryId: id('주거·관리비'), owner: 'shared', excludeFromTotal: false },
        { ...local.recurringRules[0].values[1], categoryId: id('반려동물'), owner: 'shared', excludeFromTotal: false },
      ],
    })

    // 내역은 새 id·새 분류 id·새 반복 id로, 시각은 그대로. 휴지통 내역은 옮기되 목록에는 없다
    const november = await entries('2026-11')
    expect(november).toEqual([
      {
        ...local.transactions[0],
        id: expect.stringMatching(UUID),
        categoryId: id('외식'),
        planned: false,
      },
      {
        ...local.transactions[2],
        id: expect.stringMatching(UUID),
        categoryId: id('급여', 'income'),
        planned: false,
      },
    ])
    expect(await entries('2026-10')).toEqual([
      {
        ...local.transactions[4],
        id: expect.stringMatching(UUID),
        categoryId: id('반려동물'),
        recurringRuleId: rule.id,
        planned: false,
      },
    ])
    expect(await entries('2026-09')).toMatchObject([
      { recurringRuleId: rule.id, occurrenceDate: '2026-09-25', categoryId: id('주거·관리비') },
    ])
    const rows = await db.select().from(transactions)
    expect(rows).toHaveLength(5)
    expect(rows.filter((t) => t.deletedAt !== null)).toMatchObject([
      { amount: 3_000, categoryId: id('식비'), deletedAt: new Date(stamp(20)) },
    ])

    // 예전 모양의 분배는 달마다 다섯 줄로 바꿔 옮긴다: 진우 몫 항목은 진우, 저축만 묶은 항목은 저축·투자, 나머지는 공용(고정 줄은 0원).
    // 하루 금액 보기는 줄의 항목 중 하나라도 켜져 있으면(값이 없으면 이름이 생활비인 항목) 켠다
    expect(await allocation('2026-10')).toEqual({
      allocation: {
        from: '2026-10',
        lines: [
          { line: 'shared', amount: 1_500_000, daily: true },
          { line: 'jinwoo', amount: 0, daily: false },
          { line: 'iseo', amount: 0, daily: false },
          { line: 'fixed', amount: 0 },
          { line: 'saving', amount: 0 },
        ],
      },
      started: true,
    })
    expect((await allocation('2026-11')).allocation).toEqual({
      from: '2026-11',
      lines: [
        { line: 'shared', amount: 1_700_000, daily: true },
        { line: 'jinwoo', amount: 200_000, daily: false },
        { line: 'iseo', amount: 0, daily: false },
        { line: 'fixed', amount: 0 },
        { line: 'saving', amount: 300_000 },
      ],
    })
    // DB에도 다섯 줄 모양으로 저장된다
    const allocationRows = await db.select().from(allocations)
    expect(allocationRows.map((r) => r.groups.length)).toEqual([5, 5])
    expect(list.find((c) => c.name === '반려동물')).toMatchObject({ monthlyLimit: 50_000 })
  })

  it('다시 옮기면 409. 서버에 내역이 하나라도 있어도 409', async () => {
    await http().post('/api/import').send(oldLedger()).expect(201)
    const again = await http().post('/api/import').send(oldLedger()).expect(409)
    expect(again.body).toEqual({ message: CONFLICT })

    await resetDb(db)
    const [food] = await categories()
    await http()
      .post('/api/transactions')
      .send({ type: 'expense', amount: 1000, date: '2026-11-29', categoryId: food.id })
      .expect(201)
    const res = await http().post('/api/import').send(oldLedger()).expect(409)
    expect(res.body).toEqual({ message: CONFLICT })
  })

  it('규칙에 맞지 않는 옛 장부(음수 금액)는 400이고 서버 장부는 그대로다', async () => {
    const before = await categories()
    const local = oldLedger()
    local.transactions[0].amount = -12_000
    const res = await http().post('/api/import').send(local).expect(400)
    expect(res.body).toEqual({
      message: '옮길 수 없는 기록이 있어요. 금액을 1원 이상 정수로 입력하세요.',
    })
    expect(await categories()).toEqual(before)
    expect(await db.select().from(transactions)).toEqual([])
  })

  it('예전에 고른 이모지가 있는 옛 장부는 거절하지 않고 기본 글자로 받는다', async () => {
    const local = oldLedger()
    local.categories[0].icon = '🍚'
    await http().post('/api/import').send(local).expect(201)
    expect((await categories()).find((c) => c.name === '식비')).toMatchObject({ icon: null })
  })

  it('수입 분류에 한도가 있는 옛 장부는 400이고 서버 장부는 그대로다', async () => {
    const before = await categories()
    const local = oldLedger()
    local.categories.find((c) => c.type === 'income')!.monthlyLimit = 100_000
    const res = await http().post('/api/import').send(local).expect(400)
    expect(res.body).toEqual({ message: '옮길 수 없는 기록이 있어요. 수입 카테고리에는 한도를 둘 수 없어요.' })
    expect(await categories()).toEqual(before)
  })

  it('모양이 다른 본문은 400', async () => {
    for (const body of [{}, { ...oldLedger(), version: 2 }, { ...oldLedger(), transactions: 'x' }]) {
      const res = await http().post('/api/import').send(body).expect(400)
      expect(res.body).toEqual({ message: '옮길 기록을 읽을 수 없어요.' })
    }
  })

  it('예전 모양(반복·분배 칸 없음, 분류의 hidden·아이콘·색·한도 칸 없음, 내역의 가맹점·몫 칸 없음)도 옮긴다', async () => {
    const { recurringRules: _r, allocations: _a, ...local } = oldLedger()
    const legacy = {
      ...local,
      categories: local.categories.map(({ icon: _i, color: _c, monthlyLimit: _l, ...c }) => ({
        ...c,
        hidden: false,
      })),
      transactions: local.transactions
        .filter((t) => t.recurringRuleId === null)
        .map(({ recurringRuleId: _rid, occurrenceDate: _o, merchant: _m, owner: _w, ...t }) => t),
    }
    const res = await http().post('/api/import').send(legacy).expect(201)
    expect(res.body).toEqual({ categories: 18, transactions: 3, recurringRules: 0, allocations: 0 })
    expect((await entries('2026-11')).map((t) => t.amount)).toEqual([12_000, 3_000_000])
    // 가맹점 칸이 없던 내역은 가맹점 없음(null), 몫 칸이 없던 내역은 공용
    expect((await db.select().from(transactions)).every((t) => t.merchant === null)).toBe(true)
    expect((await db.select().from(transactions)).every((t) => t.owner === 'shared')).toBe(true)
    // 아이콘·색 칸이 없던 분류는 기본 모양(null), 한도 칸이 없던 분류는 한도 없음(null)
    expect((await categories()).every((c) => c.icon === null && c.color === null)).toBe(true)
    expect((await categories()).every((c) => c.monthlyLimit === null)).toBe(true)
  })

  it('오래 쓴 큰 장부(100kb 넘음)도 받는다. 다른 요청의 본문 한도는 그대로다', async () => {
    const local = oldLedger()
    const lunch = local.transactions[0]
    for (let i = 0; i < 2000; i++) {
      local.transactions.push({ ...lunch, id: `bulk-${i}`, memo: `점심 ${i}` })
    }
    expect(JSON.stringify(local).length).toBeGreaterThan(400_000)
    const res = await http().post('/api/import').send(local).expect(201)
    expect(res.body.transactions).toBe(2005)

    const big = await http()
      .post('/api/transactions')
      .send({ ...lunch, memo: 'x'.repeat(200_000) })
      .expect(413)
    expect(big.body).toEqual({ message: '요청이 너무 커요.' })
  })

  it('JSON이 아닌 요청은 415', async () => {
    await http().post('/api/import').set('content-type', 'text/plain').send('{}').expect(415)
  })
})
