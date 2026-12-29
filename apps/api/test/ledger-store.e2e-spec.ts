import { randomUUID } from 'node:crypto'
import type { ArgumentsHost, INestApplication } from '@nestjs/common'
import { categories, transactions } from '@gagyeboo/shared'
import {
  LedgerError,
  type AllocationLine,
  type LedgerErrorKind,
  type LegacyAllocationGroup,
  type TransactionInput,
} from '@gagyeboo/shared/ledger'
import { sql } from 'drizzle-orm'
import { HttpExceptionFilter } from '../src/common/http-exception.filter.js'
import type { Database } from '../src/db/db.module.js'
import type { Clock } from '../src/ledger/clock.js'
import { DbLedgerStore } from '../src/ledger/db-ledger.store.js'
import { LedgerService } from '../src/ledger/ledger.service.js'
import { createTestApp, resetDb } from './app.js'

const today = '2026-11-29'
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/

describe('서버 장부 저장소', () => {
  let app: INestApplication
  let db: Database
  let service: LedgerService
  let tick = 0
  // 부를 때마다 1초씩 가는 시계. 저장 시각이 겹치지 않아 바뀐 줄과 안 바뀐 줄을 가려낼 수 있다
  const clock: Clock = {
    today: () => today,
    now: () => new Date(Date.UTC(2026, 10, 29, 0, 0, tick++)),
  }

  beforeAll(async () => {
    ;({ app, db } = await createTestApp({ clock }))
    service = app.get(LedgerService)
  })

  beforeEach(async () => {
    await resetDb(db)
    tick = 0
  })

  afterAll(async () => {
    await app.close()
  })

  /** DB를 직접 읽는다(장부 코어를 거치지 않고 저장된 모양 그대로 보려고) */
  const query = async <T = Record<string, unknown>>(text: string): Promise<T[]> =>
    (await db.execute(sql.raw(text))).rows as T[]

  const categoryNamed = async (name: string, type: 'income' | 'expense' = 'expense') =>
    (await service.run((l) => l.listCategories())).find((c) => c.name === name && c.type === type)!

  const lunch = (categoryId: string, date = '2026-11-28'): TransactionInput => ({
    type: 'expense',
    amount: 12_000,
    date,
    categoryId,
    paymentMethod: '신한카드',
    memo: null,
  })

  const salary = (categoryId: string, date: string): TransactionInput => ({
    type: 'income',
    amount: 3_500_000,
    date,
    categoryId,
    paymentMethod: null,
    memo: '월급',
  })

  const monthly = (transaction: TransactionInput) =>
    service.run((l) =>
      l.createRecurringRule({ frequency: 'monthly', endMonth: null, transaction }, today),
    )

  it('빈 DB에서 처음 읽으면 기본 분류 17개를 넣고, 다시 읽어도 17개 그대로', async () => {
    const first = await service.run((l) => l.listCategories())
    expect(first).toHaveLength(17)
    expect(first.every((c) => UUID.test(c.id))).toBe(true)
    expect(await db.$count(categories)).toBe(17)

    const again = await service.run((l) => l.listCategories())
    expect(again.map((c) => c.id).sort()).toEqual(first.map((c) => c.id).sort())
    expect(await db.$count(categories)).toBe(17)
  })

  it('내역의 날짜는 하루도 밀리지 않고 금액은 정수로 저장한다. 다시 읽으면 같은 모양', async () => {
    const food = await categoryNamed('식비')
    const nov = await service.run((l) => l.createTransaction(lunch(food.id)))
    const dec = await service.run((l) => l.createTransaction(lunch(food.id, '2026-12-01')))

    expect(await query(`select date::text as date, amount from transactions order by date`)).toEqual([
      { date: '2026-11-28', amount: 12_000 },
      { date: '2026-12-01', amount: 12_000 },
    ])
    expect(await service.run((l) => l.listMonthEntries('2026-11', today))).toEqual([
      { ...nov, planned: false },
    ])
    // 날짜가 오늘보다 뒤인 내역은 직접 적은 것도 예정이다
    expect(await service.run((l) => l.listMonthEntries('2026-12', today))).toEqual([
      { ...dec, planned: true },
    ])
  })

  it('지난 날짜로 반복 항목을 만들면 회차 내역과 이력 1줄을, 이후 모두 바꾸면 이력 2줄을 저장한다', async () => {
    const pay = await categoryNamed('급여', 'income')
    const input = salary(pay.id, '2026-10-25')
    const rule = await monthly(input)

    expect(
      await query(
        `select frequency, anchor_date::text as anchor_date, end_month from recurring_rules`,
      ),
    ).toEqual([{ frequency: 'monthly', anchor_date: '2026-10-25', end_month: null }])
    const occurrences = () =>
      query(
        `select occurrence_date::text as occurrence_date, date::text as date, amount
         from transactions where recurring_rule_id = '${rule.id}' order by occurrence_date`,
      )
    expect(await occurrences()).toEqual([
      { occurrence_date: '2026-10-25', date: '2026-10-25', amount: 3_500_000 },
      { occurrence_date: '2026-11-25', date: '2026-11-25', amount: 3_500_000 },
    ])
    const values = () =>
      query(`select "from"::text as "from", amount from recurring_rule_values order by "from"`)
    expect(await values()).toEqual([{ from: '2026-10-25', amount: 3_500_000 }])

    const { date: _date, ...content } = input
    const updated = await service.run((l) =>
      l.updateFromOccurrence(rule.id, '2026-11-25', { ...content, amount: 3_800_000 }),
    )
    expect(await values()).toEqual([
      { from: '2026-10-25', amount: 3_500_000 },
      { from: '2026-11-25', amount: 3_800_000 },
    ])
    expect((await occurrences()).map((r) => r.amount)).toEqual([3_500_000, 3_800_000])
    expect(await service.run((l) => l.listRecurringRules())).toEqual([updated])
  })

  it('내역·휴지통·반복 이력이 쓰는 분류를 옮겨 지우면 그 줄이 없어지고 외래 키 오류가 없다. 분배는 그대로', async () => {
    const snack = await service.run((l) => l.createCategory({ type: 'expense', name: '간식' }))
    const food = await categoryNamed('식비')
    await service.run((l) => l.createTransaction(lunch(snack.id)))
    const trashed = await service.run((l) => l.createTransaction(lunch(snack.id, '2026-11-27')))
    await service.run((l) => l.deleteTransaction(trashed.id))
    await monthly(lunch(snack.id, '2026-11-01'))
    const started = await service.run((l) => l.startAllocation(today))
    const before = await query(`select groups from allocations`)

    await service.run((l) => l.deleteCategory(snack.id, food.id))

    expect(await query(`select id from categories where id = '${snack.id}'`)).toEqual([])
    expect(await query(`select distinct category_id from transactions`)).toEqual([
      { category_id: food.id },
    ])
    expect(
      await query(`select deleted_at is not null as trashed from transactions where id = '${trashed.id}'`),
    ).toEqual([{ trashed: true }])
    expect(await query(`select distinct category_id from recurring_rule_values`)).toEqual([
      { category_id: food.id },
    ])
    // 분배는 분류를 갖지 않아 분류를 지워도 그대로다
    expect(await query(`select groups from allocations`)).toEqual(before)
    expect((await service.run((l) => l.allocationFor('2026-11'))).allocation).toEqual(started)
  })

  it('끝난 반복을 목록에서 지우거나 첫 회차부터 지우면 반복 항목과 이력 줄이 지워진다', async () => {
    const pay = await categoryNamed('급여', 'income')
    const ruleRows = (id: string) => query(`select id from recurring_rules where id = '${id}'`)
    const valueRows = (id: string) =>
      query(`select "from" from recurring_rule_values where rule_id = '${id}'`)

    const ended = await monthly(salary(pay.id, '2026-10-25'))
    const { date: _date, ...content } = salary(pay.id, '2026-10-25')
    await service.run((l) => l.updateFromOccurrence(ended.id, '2026-11-25', { ...content, amount: 1 }))
    expect(await valueRows(ended.id)).toHaveLength(2)
    await service.run((l) => l.endRule(ended.id, today))
    await service.run((l) => l.removeRule(ended.id, today))
    expect(await ruleRows(ended.id)).toEqual([])
    expect(await valueRows(ended.id)).toEqual([])
    // 이미 기록된 내역은 남고, 어느 반복에서 왔는지도 그대로다(코어 동작과 같게)
    expect(
      await query(
        `select occurrence_date::text as d from transactions
         where recurring_rule_id = '${ended.id}' and deleted_at is null order by 1`,
      ),
    ).toEqual([{ d: '2026-10-25' }, { d: '2026-11-25' }])

    const dropped = await monthly(salary(pay.id, '2026-09-25'))
    await service.run((l) => l.deleteFromOccurrence(dropped.id, '2026-09-25'))
    expect(await ruleRows(dropped.id)).toEqual([])
    expect(await valueRows(dropped.id)).toEqual([])
    expect(
      await query(
        `select count(*)::int as alive from transactions
         where recurring_rule_id = '${dropped.id}' and deleted_at is null`,
      ),
    ).toEqual([{ alive: 0 }])
  })

  it('동시에 들어온 작업은 한 줄로 서서, 내역 수가 맞고 회차가 겹치지 않는다', async () => {
    const food = await categoryNamed('식비')
    const pay = await categoryNamed('급여', 'income')
    const rule = await monthly(salary(pay.id, '2026-10-25'))

    // 첫 반복 채우기는 저장한 뒤 커밋 전에 붙잡아 두고, 그동안 나머지 작업(반복 채우기 하나 더 + 내역 10개)을 보낸다.
    // 잠금이 없으면 둘째 반복 채우기가 커밋 전 장부를 읽어 같은 회차를 또 만든다
    const later = '2027-01-31'
    let release!: () => void
    const held = new Promise<void>((resolve) => (release = resolve))
    const first = service.run(async (l) => {
      const created = await l.runRecurring(later)
      await held
      return created
    })
    const others = Promise.all([
      service.run((l) => l.runRecurring(later)),
      ...Array.from({ length: 10 }, (_, i) =>
        service.run((l) =>
          l.createTransaction(lunch(food.id, `2026-11-${String(i + 1).padStart(2, '0')}`)),
        ),
      ),
    ])
    await new Promise((resolve) => setTimeout(resolve, 200))
    release()
    const [created, [again]] = await Promise.all([first, others])

    expect([created, again].sort()).toEqual([0, 2])
    expect(await db.$count(transactions)).toBe(2 + 10 + 2)
    expect(
      await query(
        `select occurrence_date::text as d from transactions
         where recurring_rule_id = '${rule.id}' order by 1`,
      ),
    ).toEqual([{ d: '2026-10-25' }, { d: '2026-11-25' }, { d: '2026-12-25' }, { d: '2027-01-25' }])
  })

  it('분류의 아이콘·색을 저장하고 다시 읽는다. 고친 분류 줄만 쓴다', async () => {
    const food = await categoryNamed('식비')
    const categoryRows = () =>
      query<{ id: string; xmin: string; icon: string | null; color: string | null }>(
        `select id, xmin::text as xmin, icon, color from categories order by id`,
      )
    const before = await categoryRows()
    expect(before.every((r) => r.icon === null && r.color === null)).toBe(true)

    const updated = await service.run((l) => l.updateCategory(food.id, { icon: '식', color: 'red' }))
    expect(updated).toMatchObject({ id: food.id, icon: '식', color: 'red' })

    const after = await categoryRows()
    const changed = after.filter((row, i) => row.xmin !== before[i].xmin).map((r) => r.id)
    expect(changed).toEqual([food.id])
    expect(after.find((r) => r.id === food.id)).toMatchObject({ icon: '식', color: 'red' })
    expect(await categoryNamed('식비')).toEqual(updated)

    await service.run((l) => l.updateCategory(food.id, { icon: null, color: null }))
    expect((await categoryRows()).find((r) => r.id === food.id)).toMatchObject({
      icon: null,
      color: null,
    })
  })

  it('분류의 월 한도를 저장하고 다시 읽는다. 고친 분류 줄만 쓴다', async () => {
    const dining = await categoryNamed('외식')
    const categoryRows = () =>
      query<{ id: string; xmin: string; monthly_limit: number | null }>(
        `select id, xmin::text as xmin, monthly_limit from categories order by id`,
      )
    const before = await categoryRows()
    expect(before.every((r) => r.monthly_limit === null)).toBe(true)

    const updated = await service.run((l) => l.updateCategory(dining.id, { monthlyLimit: 300_000 }))
    expect(updated).toMatchObject({ id: dining.id, monthlyLimit: 300_000 })
    const after = await categoryRows()
    const changed = after.filter((row, i) => row.xmin !== before[i].xmin).map((r) => r.id)
    expect(changed).toEqual([dining.id])
    expect(after.find((r) => r.id === dining.id)).toMatchObject({ monthly_limit: 300_000 })
    expect(await categoryNamed('외식')).toEqual(updated)

    await service.run((l) => l.updateCategory(dining.id, { monthlyLimit: null }))
    expect((await categoryRows()).find((r) => r.id === dining.id)).toMatchObject({ monthly_limit: null })
  })

  it('분배 다섯 줄을 groups 칸에 담아 저장하고 다시 읽는다. 고정·저축·투자 줄에는 하루 금액 보기 칸이 없다', async () => {
    const started = await service.run((l) => l.startAllocation(today))
    const stored = async () =>
      (await query<{ groups: AllocationLine[] }>(`select groups from allocations`))[0].groups
    expect(await stored()).toEqual(started.lines)
    expect(started.lines.map((l) => [l.line, l.daily ?? null])).toEqual([
      ['shared', true],
      ['jinwoo', false],
      ['iseo', false],
      ['fixed', null],
      ['saving', null],
    ])

    const saved = await service.run((l) =>
      l.saveAllocation(
        '2026-11',
        started.lines.map((line) =>
          line.line === 'shared'
            ? { ...line, amount: 1_000, daily: false }
            : line.line === 'iseo'
              ? { ...line, daily: true }
              : line.line === 'fixed'
                ? { ...line, amount: 810 }
                : line,
        ),
        today,
      ),
    )
    expect(await stored()).toEqual(saved.lines)
    expect((await stored())[3]).toEqual({ line: 'fixed', amount: 810 })
    expect((await stored())[4]).toEqual({ line: 'saving', amount: 0 })
    expect((await service.run((l) => l.allocationFor('2026-11'))).allocation).toEqual(saved)
  })

  it('예전 모양으로 저장된 분배는 읽을 때 그 장부의 합계 제외 분류로 다섯 줄로 바꾸고, 장부를 저장하면 다섯 줄 모양으로 바뀐다', async () => {
    const food = await categoryNamed('식비')
    const saving = await categoryNamed('저축')
    const legacy: LegacyAllocationGroup[] = [
      { id: randomUUID(), name: '생활비', amount: 300_000, categoryIds: [food.id] },
      { id: randomUUID(), name: '저축', amount: 200_000, categoryIds: [saving.id], daily: true },
      { id: randomUUID(), name: '이서 용돈', amount: 100_000, categoryIds: [], owner: 'iseo' },
    ]
    const converted: AllocationLine[] = [
      // 생활비는 하루 금액 보기 값이 없어 이름으로 켜진 것으로 본다. 저축·투자 줄에는 하루 금액 보기가 없다
      { line: 'shared', amount: 300_000, daily: true },
      { line: 'jinwoo', amount: 0, daily: false },
      { line: 'iseo', amount: 100_000, daily: false },
      // 예전 모양에는 고정 줄이 없어 0원
      { line: 'fixed', amount: 0 },
      { line: 'saving', amount: 200_000 },
    ]
    const stored = async () => (await query<{ groups: unknown }>(`select groups from allocations`))[0].groups
    await db.execute(
      sql`insert into allocations (from_month, groups) values ('2026-10', ${JSON.stringify(legacy)}::jsonb)`,
    )
    // 읽기만 하면 DB 줄은 그대로다
    expect((await service.run((l) => l.allocationFor('2026-11'))).allocation).toEqual({
      from: '2026-10',
      lines: converted,
    })
    expect(await stored()).toEqual(legacy)
    // 장부를 저장하면(분배가 아닌 변경이어도) 줄 모양으로 저장된다. 금액을 정한 적 없는 사람 줄은 저장하지 않는다
    await service.run((l) => l.createTransaction(lunch(food.id)))
    expect(await stored()).toEqual(converted.filter((l) => l.line !== 'jinwoo'))
    expect((await service.run((l) => l.allocationFor('2026-11'))).allocation).toEqual({
      from: '2026-10',
      lines: converted,
    })
    // 다섯 줄 모양이 된 뒤에는 다른 것을 저장해도 분배 줄을 다시 쓰지 않는다
    const xmin = async () => (await query<{ xmin: string }>(`select xmin from allocations`))[0].xmin
    const before = await xmin()
    await service.run((l) => l.createTransaction(lunch(food.id, '2026-11-27')))
    expect(await xmin()).toBe(before)
  })

  it('고정 줄 전의 네 줄로 저장된 분배는 고정 줄을 0원으로 채워 읽고, 장부를 저장하면 다섯 줄 모양으로 바뀐다', async () => {
    const food = await categoryNamed('식비')
    const fourLines = [
      { line: 'shared', amount: 1_310_000, daily: true },
      { line: 'jinwoo', amount: 700_000, daily: false },
      { line: 'iseo', amount: 500_000, daily: true },
      { line: 'saving', amount: 1_500_000 },
    ]
    const fiveLines: AllocationLine[] = [
      { line: 'shared', amount: 1_310_000, daily: true },
      { line: 'jinwoo', amount: 700_000, daily: false },
      { line: 'iseo', amount: 500_000, daily: true },
      { line: 'fixed', amount: 0 },
      { line: 'saving', amount: 1_500_000 },
    ]
    const stored = async () => (await query<{ groups: unknown }>(`select groups from allocations`))[0].groups
    await db.execute(
      sql`insert into allocations (from_month, groups) values ('2026-10', ${JSON.stringify(fourLines)}::jsonb)`,
    )
    // 읽기만 하면 DB 줄은 그대로다
    expect((await service.run((l) => l.allocationFor('2026-11'))).allocation).toEqual({
      from: '2026-10',
      lines: fiveLines,
    })
    expect(await stored()).toEqual(fourLines)
    // 장부를 저장하면(분배가 아닌 변경이어도) 다섯 줄 모양으로 저장된다
    await service.run((l) => l.createTransaction(lunch(food.id)))
    expect(await stored()).toEqual(fiveLines)
  })

  it('내역·반복 이력의 몫을 저장하고 다시 읽는다. 몫만 바꿔도 그 줄을 쓰고 다른 줄은 그대로', async () => {
    const food = await categoryNamed('식비')
    const pay = await categoryNamed('급여', 'income')
    const mine = await service.run((l) => l.createTransaction({ ...lunch(food.id), owner: 'jinwoo' }))
    const other = await service.run((l) => l.createTransaction(lunch(food.id, '2026-11-27')))
    const txRows = () =>
      query<{ id: string; xmin: string; owner: string }>(
        `select id, xmin::text as xmin, owner::text as owner from transactions order by id`,
      )
    const before = await txRows()
    expect(before.find((r) => r.id === mine.id)?.owner).toBe('jinwoo')
    expect(before.find((r) => r.id === other.id)?.owner).toBe('shared')

    // 몫만 바꾼다(나머지 내용은 그대로)
    await service.run((l) => l.updateTransaction(mine.id, { ...lunch(food.id), owner: 'iseo' }))
    const after = await txRows()
    expect(after.find((r) => r.id === mine.id)?.owner).toBe('iseo')
    expect(after.filter((row, i) => row.xmin !== before[i].xmin).map((r) => r.id)).toEqual([mine.id])
    expect((await service.run((l) => l.listMonthEntries('2026-11', today))).map((e) => [e.id, e.owner])).toEqual(
      expect.arrayContaining([
        [mine.id, 'iseo'],
        [other.id, 'shared'],
      ]),
    )

    const rule = await monthly({ ...salary(pay.id, '2026-10-25'), owner: 'jinwoo' })
    const values = () =>
      query(
        `select "from"::text as "from", owner::text as owner from recurring_rule_values
         where rule_id = '${rule.id}' order by "from"`,
      )
    expect(await values()).toEqual([{ from: '2026-10-25', owner: 'jinwoo' }])
    // '이후 모두'로 몫만 바꾸면 이력 줄이 하나 늘고, 저장된 이후 회차의 몫도 DB에서 바뀐다
    const { date: _date, ...content } = salary(pay.id, '2026-11-25')
    const updated = await service.run((l) => l.updateFromOccurrence(rule.id, '2026-11-25', { ...content, owner: 'iseo' }))
    expect(await values()).toEqual([
      { from: '2026-10-25', owner: 'jinwoo' },
      { from: '2026-11-25', owner: 'iseo' },
    ])
    expect(
      await query(
        `select occurrence_date::text as d, owner::text as owner from transactions
         where recurring_rule_id = '${rule.id}' order by occurrence_date`,
      ),
    ).toEqual([
      { d: '2026-10-25', owner: 'jinwoo' },
      { d: '2026-11-25', owner: 'iseo' },
    ])
    expect(await service.run((l) => l.listRecurringRules())).toEqual([updated])
  })

  it('저장은 달라진 줄만 쓴다: 다른 내역을 더해도 기존 내역·분류 줄은 그대로', async () => {
    const food = await categoryNamed('식비')
    const first = await service.run((l) => l.createTransaction(lunch(food.id)))
    // xmin은 줄을 고칠 때마다 바뀐다. 같은 값으로 덮어써도 바뀌므로 '안 건드림'을 확인할 수 있다
    const firstRow = () =>
      query(`select xmin::text as xmin, updated_at from transactions where id = '${first.id}'`)
    const categoryRows = () => query(`select id, xmin::text as xmin from categories order by id`)
    const before = { tx: await firstRow(), categories: await categoryRows() }

    await service.run((l) => l.createTransaction(lunch(food.id, '2026-11-27')))

    expect({ tx: await firstRow(), categories: await categoryRows() }).toEqual(before)
    const entries = await service.run((l) => l.listMonthEntries('2026-11', today))
    expect(entries.find((e) => e.id === first.id)?.updatedAt).toBe(first.updatedAt)
  })

  it('지울 내역을 먼저 지워, 같은 회차를 새 줄로 바꿔 저장해도 유니크 제약에 걸리지 않는다', async () => {
    const pay = await categoryNamed('급여', 'income')
    await monthly(salary(pay.id, '2026-10-25'))
    const replacement = randomUUID()
    // 저장소를 직접 써서, 한 번의 저장에서 회차 줄 하나를 지우고 같은 회차의 새 줄을 넣는다
    await db.transaction(async (tx) => {
      const store = new DbLedgerStore(tx)
      const state = await store.load()
      const old = state.transactions.find((t) => t.occurrenceDate === '2026-11-25')!
      state.transactions = [
        ...state.transactions.filter((t) => t.id !== old.id),
        { ...old, id: replacement, amount: 3_600_000 },
      ]
      await store.save(state)
    })
    expect(
      await query(`select id, amount from transactions where occurrence_date = '2026-11-25'`),
    ).toEqual([{ id: replacement, amount: 3_600_000 }])
  })

  it('작업 하나가 중간에 실패하면 그 안에서 쓴 것도 모두 되돌린다', async () => {
    const food = await categoryNamed('식비')
    await expect(
      service.run(async (l) => {
        await l.createTransaction(lunch(food.id))
        throw new LedgerError('중간에 실패')
      }),
    ).rejects.toThrow('중간에 실패')
    expect(await db.$count(transactions)).toBe(0)
  })

  it('장부 오류는 종류에 맞는 상태 코드와 그 문구로 답한다', () => {
    const filter = new HttpExceptionFilter()
    const respond = (kind: LedgerErrorKind) => {
      const sent: { status?: number; body?: unknown } = {}
      const res = {
        status(code: number) {
          sent.status = code
          return res
        },
        json(body: unknown) {
          sent.body = body
        },
      }
      const host = { switchToHttp: () => ({ getResponse: () => res }) } as unknown as ArgumentsHost
      filter.catch(new LedgerError('문구', kind), host)
      return sent
    }
    expect(respond('invalid')).toEqual({ status: 400, body: { message: '문구' } })
    expect(respond('not_found')).toEqual({ status: 404, body: { message: '문구' } })
    expect(respond('conflict')).toEqual({ status: 409, body: { message: '문구' } })
  })
})
