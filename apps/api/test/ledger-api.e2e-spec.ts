import { randomUUID } from 'node:crypto'
import type { ArgumentsHost, INestApplication } from '@nestjs/common'
import { allocations, categories, recurringRuleValues, transactions } from '@gagyeboo/shared'
import type {
  Allocation,
  AllocationLine,
  Category,
  MonthEntry,
  MonthTotals,
  RecurringRule,
  RuleContent,
  Transaction,
  TransactionInput,
} from '@gagyeboo/shared/ledger'
import { eq, sql } from 'drizzle-orm'
import request from 'supertest'
import { HttpExceptionFilter } from '../src/common/http-exception.filter.js'
import type { Database } from '../src/db/db.module.js'
import type { Clock } from '../src/ledger/clock.js'
import { createTestApp, resetDb } from './app.js'

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/
/** 어디에도 없는 id */
const MISSING_ID = '3f1c9a3e-8a0a-4a4f-9f5e-1c2b3d4e5f60'

// 기대값은 장부 코어 테스트(packages/shared/src/ledger/core.test.ts)와 같게 둔다. 서버와 화면이 같은 결과를 내야 한다
describe('장부 API', () => {
  let app: INestApplication
  let db: Database
  let today = '2026-11-29'
  let tick = 0
  // 오늘은 고정(테스트마다 바꿀 수 있음), 지금은 부를 때마다 1초씩 간다(수정 시각 순서가 갈리게)
  const clock: Clock = {
    today: () => today,
    now: () => new Date(Date.UTC(2026, 10, 29, 0, 0, tick++)),
  }
  const http = () => request(app.getHttpServer())

  beforeAll(async () => {
    ;({ app, db } = await createTestApp({ clock }))
  })

  beforeEach(async () => {
    await resetDb(db)
    today = '2026-11-29'
    tick = 0
  })

  afterAll(async () => {
    await app.close()
  })

  /** 요청이 그 상태 코드와 문구로 실패하는지 */
  const fails = async (req: request.Test, status: number, message: string) => {
    const res = await req
    expect({ status: res.status, body: res.body }).toEqual({ status, body: { message } })
  }

  const categoryId = async (name: string, type: 'income' | 'expense' = 'expense') => {
    const list: Category[] = (await http().get('/api/categories').expect(200)).body
    return list.find((c) => c.name === name && c.type === type)!.id
  }

  const entries = async (month: string): Promise<MonthEntry[]> =>
    (await http().get('/api/entries').query({ month }).expect(200)).body

  const addTransaction = async (input: TransactionInput): Promise<Transaction> =>
    (await http().post('/api/transactions').send(input).expect(201)).body

  describe('내역', () => {
    const lunch = (categoryId: string): TransactionInput => ({
      type: 'expense',
      amount: 12_000,
      date: '2026-11-28',
      categoryId,
      paymentMethod: ' 신한카드 ',
      memo: '  ',
    })

    it('추가하면 201로 다듬은 내역을 주고, 그 달 목록에만 보인다', async () => {
      const dining = await categoryId('외식')
      const tx = await addTransaction(lunch(dining))
      expect(tx).toEqual({
        id: expect.stringMatching(UUID),
        type: 'expense',
        amount: 12_000,
        date: '2026-11-28',
        categoryId: dining,
        paymentMethod: '신한카드',
        memo: null,
        merchant: null,
        owner: 'shared',
        excludeFromTotal: false,
        recurringRuleId: null,
        occurrenceDate: null,
        createdAt: tx.createdAt,
        updatedAt: tx.createdAt,
        deletedAt: null,
      })
      expect(await entries('2026-11')).toEqual([{ ...tx, planned: false }])
      expect(await entries('2026-10')).toEqual([])
    })

    it('고치면 200(작성 시각은 그대로), 지우면 204로 목록에서 빠진다', async () => {
      const dining = await categoryId('외식')
      const tx = await addTransaction(lunch(dining))
      const res = await http()
        .patch(`/api/transactions/${tx.id}`)
        .send({ ...lunch(dining), amount: 15_000, date: '2026-10-31' })
        .expect(200)
      const updated: Transaction = res.body
      expect(updated).toMatchObject({ id: tx.id, amount: 15_000, date: '2026-10-31', createdAt: tx.createdAt })
      expect(updated.updatedAt > tx.updatedAt).toBe(true)
      expect(await entries('2026-10')).toEqual([{ ...updated, planned: false }])
      expect(await entries('2026-11')).toEqual([])

      const removed = await http().delete(`/api/transactions/${tx.id}`).expect(204)
      expect(removed.text).toBe('')
      expect(await entries('2026-10')).toEqual([])
      // 휴지통에 간 내역은 고칠 수 없다(장부 코어 문구). 다시 지우는 것은 아무 일 없이 204
      await fails(
        http().patch(`/api/transactions/${tx.id}`).send(lunch(dining)),
        400,
        '이미 지워진 내역입니다.',
      )
      await http().delete(`/api/transactions/${tx.id}`).expect(204)
    })

    it('잘못된 입력은 400과 장부 코어와 같은 문구이고, 아무것도 저장하지 않는다', async () => {
      const dining = await categoryId('외식')
      const cases: [object, string][] = [
        [{ ...lunch(dining), amount: 0 }, '금액을 1원 이상 정수로 입력하세요.'],
        [{ ...lunch(dining), amount: 10.5 }, '금액을 1원 이상 정수로 입력하세요.'],
        [{ ...lunch(dining), amount: '12000' }, '금액을 1원 이상 정수로 입력하세요.'],
        [{ ...lunch(dining), amount: 2_147_483_648 }, '금액을 1원 이상 정수로 입력하세요.'],
        [{ ...lunch(dining), amount: undefined }, '금액을 1원 이상 정수로 입력하세요.'],
        [{ ...lunch(dining), date: '2026-02-30' }, '날짜를 확인하세요.'],
        [{ ...lunch(dining), date: 20261128 }, '날짜를 확인하세요.'],
        [{ ...lunch(dining), type: 'income' }, '카테고리를 고르세요.'],
        [{ ...lunch(dining), categoryId: 'nope' }, '카테고리를 고르세요.'],
        [{ ...lunch(dining), type: 'transfer' }, '수입인지 지출인지 고르세요.'],
      ]
      for (const [body, message] of cases) {
        await fails(http().post('/api/transactions').send(body), 400, message)
      }
      await http().post('/api/transactions').send({ ...lunch(dining), source: 'sms' }).expect(400)
      await http().post('/api/transactions').send().set('content-type', 'application/json').expect(400)
      expect(await db.$count(transactions)).toBe(0)
    })

    it('화면이 정한 id로 만들고, 같은 id로 다시 보내면 201로 처음 내역을 그대로 주며 DB에는 한 줄뿐이다', async () => {
      const dining = await categoryId('외식')
      const id = randomUUID()
      const first: Transaction = (
        await http().post('/api/transactions').send({ ...lunch(dining), id }).expect(201)
      ).body
      expect(first).toMatchObject({ id, amount: 12_000, paymentMethod: '신한카드' })
      // 보냈는데 응답만 못 받은 화면이 같은 id로 다시 보낸다(내용이 달라도 처음 것 그대로)
      const again: Transaction = (
        await http()
          .post('/api/transactions')
          .send({ ...lunch(dining), id, amount: 99_000 })
          .expect(201)
      ).body
      expect(again).toEqual(first)
      const rows = await db.select().from(transactions).where(eq(transactions.id, id))
      expect(rows).toHaveLength(1)
      expect(rows[0].amount).toBe(12_000)
      expect(await db.$count(transactions)).toBe(1)
      expect(await entries('2026-11')).toEqual([{ ...first, planned: false }])
    })

    it('같은 id의 내역이 휴지통에 있으면 되살리지 않고 그 내역을 준다', async () => {
      const dining = await categoryId('외식')
      const id = randomUUID()
      await http().post('/api/transactions').send({ ...lunch(dining), id }).expect(201)
      await http().delete(`/api/transactions/${id}`).expect(204)
      const again: Transaction = (
        await http().post('/api/transactions').send({ ...lunch(dining), id }).expect(201)
      ).body
      expect(again.id).toBe(id)
      expect(again.deletedAt).not.toBeNull()
      expect(await db.$count(transactions)).toBe(1)
      expect(await entries('2026-11')).toEqual([])
    })

    it('id 모양이 틀리면 400 내역 id를 확인하세요, 고치기 본문의 id는 받지 않는다', async () => {
      const dining = await categoryId('외식')
      for (const bad of ['nope', 'expense-1', '', 1, null]) {
        await fails(
          http().post('/api/transactions').send({ ...lunch(dining), id: bad }),
          400,
          '내역 id를 확인하세요.',
        )
      }
      expect(await db.$count(transactions)).toBe(0)
      const tx = await addTransaction(lunch(dining))
      await http()
        .patch(`/api/transactions/${tx.id}`)
        .send({ ...lunch(dining), id: randomUUID() })
        .expect(400)
    })

    it('결제수단·메모는 보내지 않으면 비운다', async () => {
      const dining = await categoryId('외식')
      const { paymentMethod: _p, memo: _m, ...rest } = lunch(dining)
      const tx = await addTransaction(rest as TransactionInput)
      expect(tx).toMatchObject({ paymentMethod: null, memo: null })
    })

    it('가맹점은 다듬어 DB에 저장한다. 고치기 본문에 없으면 그대로, null이면 지운다', async () => {
      const dining = await categoryId('외식')
      const tx = await addTransaction({ ...lunch(dining), merchant: '  스타벅스 강남점 ' })
      expect(tx.merchant).toBe('스타벅스 강남점')
      const stored = async () =>
        (await db.select({ merchant: transactions.merchant }).from(transactions).where(eq(transactions.id, tx.id)))[0]
          .merchant
      expect(await stored()).toBe('스타벅스 강남점')
      // 가맹점 칸이 없는 화면(예전 화면)의 고치기는 가맹점을 건드리지 않는다
      const kept: Transaction = (
        await http().patch(`/api/transactions/${tx.id}`).send({ ...lunch(dining), amount: 15_000 }).expect(200)
      ).body
      expect(kept).toMatchObject({ amount: 15_000, merchant: '스타벅스 강남점' })
      expect(await stored()).toBe('스타벅스 강남점')
      await http()
        .patch(`/api/transactions/${tx.id}`)
        .send({ ...lunch(dining), merchant: '스타벅스' })
        .expect(200)
      expect(await stored()).toBe('스타벅스')
      await http()
        .patch(`/api/transactions/${tx.id}`)
        .send({ ...lunch(dining), merchant: null })
        .expect(200)
      expect(await stored()).toBeNull()
      expect((await entries('2026-11'))[0].merchant).toBeNull()
      // 직접 적은 내역(가맹점을 보내지 않음)은 가맹점이 없다
      expect((await addTransaction(lunch(dining))).merchant).toBeNull()
      await fails(
        http().post('/api/transactions').send({ ...lunch(dining), merchant: 1 }),
        400,
        '가맹점을 확인하세요.',
      )
    })

    it('몫은 DB에 저장한다. 빠지면 공용, 고치기 본문에 없으면 그대로, 목록 밖이면 400 누구 몫인지 고르세요.', async () => {
      const dining = await categoryId('외식')
      const tx = await addTransaction({ ...lunch(dining), owner: 'jinwoo' })
      expect(tx.owner).toBe('jinwoo')
      const stored = async () =>
        (await db.select({ owner: transactions.owner }).from(transactions).where(eq(transactions.id, tx.id)))[0].owner
      expect(await stored()).toBe('jinwoo')
      expect((await entries('2026-11'))[0].owner).toBe('jinwoo')
      // 몫 칸이 없는 화면(예전 화면)의 고치기는 몫을 건드리지 않는다
      const kept: Transaction = (
        await http().patch(`/api/transactions/${tx.id}`).send({ ...lunch(dining), amount: 15_000 }).expect(200)
      ).body
      expect(kept).toMatchObject({ amount: 15_000, owner: 'jinwoo' })
      expect(await stored()).toBe('jinwoo')
      await http()
        .patch(`/api/transactions/${tx.id}`)
        .send({ ...lunch(dining), owner: 'iseo' })
        .expect(200)
      expect(await stored()).toBe('iseo')
      // 몫을 보내지 않은 새 내역은 공용
      const plain = await addTransaction(lunch(dining))
      expect(plain.owner).toBe('shared')
      expect(
        (await db.select({ owner: transactions.owner }).from(transactions).where(eq(transactions.id, plain.id)))[0]
          .owner,
      ).toBe('shared')
      for (const bad of ['mom', '진우', null]) {
        await fails(
          http().post('/api/transactions').send({ ...lunch(dining), owner: bad }),
          400,
          '누구 몫인지 고르세요.',
        )
        await fails(
          http().patch(`/api/transactions/${tx.id}`).send({ ...lunch(dining), owner: bad }),
          400,
          '누구 몫인지 고르세요.',
        )
      }
      expect(await stored()).toBe('iseo')
      expect(await db.$count(transactions)).toBe(2)
    })

    it('지출 1건 합계 제외는 DB에 저장한다. 빠지면 false, 고치기 본문에 없으면 그대로, boolean이 아니면 400', async () => {
      const dining = await categoryId('외식')
      const tx = await addTransaction({ ...lunch(dining), excludeFromTotal: true })
      expect(tx.excludeFromTotal).toBe(true)
      const stored = async () =>
        (
          await db
            .select({ excluded: transactions.excludeFromTotal })
            .from(transactions)
            .where(eq(transactions.id, tx.id))
        )[0].excluded
      expect(await stored()).toBe(true)
      expect((await entries('2026-11'))[0].excludeFromTotal).toBe(true)
      // 칸이 없는 화면(예전 화면)의 고치기는 건드리지 않는다
      await http()
        .patch(`/api/transactions/${tx.id}`)
        .send({ ...lunch(dining), amount: 15_000 })
        .expect(200)
      expect(await stored()).toBe(true)
      // 최근 달 합계(통계)는 월 요약과 같은 규칙: 지출이 아니라 합계 제외 지출로 센다
      expect((await addTransaction(lunch(dining))).excludeFromTotal).toBe(false)
      const months: MonthTotals[] = (await http().get('/api/stats/months').query({ end: '2026-11' }).expect(200)).body
      expect(months.at(-1)).toEqual({ month: '2026-11', income: 0, expense: 12_000, excludedExpense: 15_000 })
      await http()
        .patch(`/api/transactions/${tx.id}`)
        .send({ ...lunch(dining), excludeFromTotal: false })
        .expect(200)
      expect(await stored()).toBe(false)
      for (const bad of ['yes', 1, null]) {
        await fails(
          http().post('/api/transactions').send({ ...lunch(dining), excludeFromTotal: bad }),
          400,
          '지출 합계에 넣을지 확인하세요.',
        )
      }
    })

    it('없는 내역은 고치거나 지우면 404, 휴지통 내역은 고치면 400·지우면 204', async () => {
      const dining = await categoryId('외식')
      for (const id of [MISSING_ID, 'nope']) {
        await fails(http().patch(`/api/transactions/${id}`).send(lunch(dining)), 404, '없는 내역입니다.')
        await fails(http().delete(`/api/transactions/${id}`), 404, '없는 내역입니다.')
      }

      const trashed = await addTransaction(lunch(dining))
      await http().delete(`/api/transactions/${trashed.id}`).expect(204)
      await fails(
        http().patch(`/api/transactions/${trashed.id}`).send(lunch(dining)),
        400,
        '이미 지워진 내역입니다.',
      )
      await http().delete(`/api/transactions/${trashed.id}`).expect(204)
    })

    it('계산한 예정 내역(rule:…)의 id는 예전처럼 고치면 400, 지우면 204', async () => {
      const dining = await categoryId('외식')
      const virtualId = `rule:${MISSING_ID}:2026-12-25`
      await fails(
        http().patch(`/api/transactions/${virtualId}`).send(lunch(dining)),
        400,
        '이미 지워진 내역입니다.',
      )
      await http().delete(`/api/transactions/${virtualId}`).expect(204)
    })

    it('분류별 사용 횟수와 최근에 쓴 결제수단', async () => {
      const dining = await categoryId('외식')
      const food = await categoryId('식비')
      await addTransaction(lunch(dining))
      await addTransaction({ ...lunch(dining), paymentMethod: '현금' })
      await addTransaction({ ...lunch(food), paymentMethod: null })
      expect((await http().get('/api/category-usage').expect(200)).body).toEqual({
        [dining]: 2,
        [food]: 1,
      })
      expect((await http().get('/api/payment-methods').expect(200)).body).toEqual(['현금', '신한카드'])
    })

    it('처음(빈 장부)에는 사용 횟수·결제수단이 비어 있다', async () => {
      expect((await http().get('/api/category-usage').expect(200)).body).toEqual({})
      expect((await http().get('/api/payment-methods').expect(200)).body).toEqual([])
    })
  })

  describe('휴지통과 여러 건 지우기', () => {
    let dining: string
    const lunch = (date = '2026-11-28'): TransactionInput => ({
      type: 'expense',
      amount: 12_000,
      date,
      categoryId: dining,
      paymentMethod: null,
      memo: '점심',
    })
    const trash = async (): Promise<Transaction[]> =>
      (await http().get('/api/transactions/trash').expect(200)).body
    const removeMany = (ids: unknown) => http().post('/api/transactions/delete').send({ ids })
    const restore = (ids: unknown) => http().post('/api/transactions/restore').send({ ids })

    beforeEach(async () => {
      dining = await categoryId('외식')
    })

    it('휴지통은 지운 내역을 지운 시각이 늦은 순서로 준다', async () => {
      expect(await trash()).toEqual([])
      const a = await addTransaction(lunch())
      const b = await addTransaction(lunch())
      await addTransaction(lunch())
      await http().delete(`/api/transactions/${b.id}`).expect(204)
      await http().delete(`/api/transactions/${a.id}`).expect(204)
      const list = await trash()
      expect(list).toEqual([
        { ...a, deletedAt: expect.any(String) },
        { ...b, deletedAt: expect.any(String) },
      ])
      expect(list[0].deletedAt! > list[1].deletedAt!).toBe(true)
    })

    it('여러 건 지우기는 204로 한 번에 휴지통으로 보내고, 되살리기는 204로 지우기 전 그대로 돌려놓는다', async () => {
      const early = await addTransaction(lunch('2026-11-02'))
      const late = await addTransaction(lunch('2026-11-20'))
      const kept = await addTransaction(lunch())
      const removed = await removeMany([early.id, late.id, early.id]).expect(204)
      expect(removed.text).toBe('')
      expect(await entries('2026-11')).toEqual([{ ...kept, planned: false }])
      // 같은 시각에 지웠으니 거래일이 늦은 것부터
      const list = await trash()
      expect(list.map((t) => t.id)).toEqual([late.id, early.id])
      expect(list[0].deletedAt).toBe(list[1].deletedAt)

      // 이미 살아 있는 내역이 섞여도 그대로 둔다
      const restored = await restore([early.id, kept.id]).expect(204)
      expect(restored.text).toBe('')
      expect((await entries('2026-11')).map((e) => e.id).sort()).toEqual([early.id, kept.id].sort())
      expect((await entries('2026-11')).find((e) => e.id === early.id)).toEqual({ ...early, planned: false })
      expect((await trash()).map((t) => t.id)).toEqual([late.id])
      // 이미 휴지통인 내역을 다시 지워도 204, 지운 시각은 그대로
      await removeMany([late.id]).expect(204)
      expect((await trash())[0].deletedAt).toBe(list[0].deletedAt)
    })

    it('없는 id가 하나라도 있으면 404 없는 내역입니다, 아무것도 바꾸지 않는다', async () => {
      const a = await addTransaction(lunch())
      for (const bad of [MISSING_ID, 'nope']) {
        await fails(removeMany([a.id, bad]), 404, '없는 내역입니다.')
      }
      expect(await entries('2026-11')).toEqual([{ ...a, planned: false }])
      await removeMany([a.id]).expect(204)
      for (const bad of [MISSING_ID, 'nope', `rule:${MISSING_ID}:2026-12-25`]) {
        await fails(restore([a.id, bad]), 404, '없는 내역입니다.')
      }
      expect((await trash()).map((t) => t.id)).toEqual([a.id])
    })

    it('id 목록이 비었거나 모양이 틀리면 400 내역을 고르세요, 500건을 넘으면 400', async () => {
      const a = await addTransaction(lunch())
      for (const path of ['/api/transactions/delete', '/api/transactions/restore']) {
        for (const body of [{ ids: [] }, {}, { ids: a.id }, { ids: [1] }]) {
          await fails(http().post(path).send(body), 400, '내역을 고르세요.')
        }
        const tooMany = Array.from({ length: 501 }, () => a.id)
        await fails(http().post(path).send({ ids: tooMany }), 400, '한 번에 500건까지 할 수 있어요.')
        await http().post(path).set('content-type', 'text/plain').send(JSON.stringify({ ids: [a.id] })).expect(415)
      }
      expect(await entries('2026-11')).toEqual([{ ...a, planned: false }])
    })
  })

  describe('붙여넣기 초안', () => {
    const lookup = (items: object[]) => http().post('/api/transactions/lookup').send({ items })
    const apply = (body: object) => http().post('/api/transactions/apply').send(body)
    const trash = async (): Promise<Transaction[]> =>
      (await http().get('/api/transactions/trash').expect(200)).body
    const draft = (over: object = {}) => ({
      type: 'expense',
      amount: 12_000,
      date: '2026-11-28',
      merchant: '스타벅스',
      cancel: false,
      ...over,
    })
    const coffee = (categoryId: string, over: Partial<TransactionInput> = {}): TransactionInput => ({
      type: 'expense',
      amount: 12_000,
      date: '2026-11-28',
      categoryId,
      paymentMethod: null,
      memo: null,
      merchant: '스타벅스',
      ...over,
    })

    it('맞춰 보기: 200으로 초안 순서대로 추천 분류·중복·취소 원래 내역을 DB에서 찾아 주고, 아무것도 바꾸지 않는다', async () => {
      const dining = await categoryId('외식')
      const food = await categoryId('식비')
      await addTransaction(coffee(food, { date: '2026-11-01', amount: 4_500 }))
      const latest = await addTransaction(coffee(dining, { date: '2026-11-20', amount: 15_000, merchant: ' STARBUCKS  ' }))
      const twin = await addTransaction(coffee(dining, { merchant: '스타벅스' }))
      const count = await db.$count(transactions)
      const res = await lookup([
        draft({ merchant: 'starbucks' }),
        draft(),
        draft({ amount: 12_000, cancel: true }),
        draft({ amount: 5_000, date: '2026-11-21', merchant: 'Starbucks', cancel: true }),
        draft({ amount: 99_000, cancel: true }),
        draft({ merchant: null }),
      ]).expect(200)
      const [byName, duplicate, cancelSame, cancelPartial, cancelNone, noMerchant] = res.body
      expect(byName).toEqual({ suggestedCategoryId: dining, duplicates: [], original: null })
      expect(duplicate).toEqual({ suggestedCategoryId: dining, duplicates: [twin], original: null })
      expect(cancelSame).toEqual({
        suggestedCategoryId: dining,
        duplicates: [],
        original: { action: 'trash', transaction: twin },
      })
      expect(cancelPartial.original).toEqual({ action: 'reduce', transaction: latest, newAmount: 10_000 })
      expect(cancelNone.original).toBeNull()
      expect(noMerchant).toEqual({ suggestedCategoryId: null, duplicates: [], original: null })
      expect(await db.$count(transactions)).toBe(count)
    })

    it('맞춰 보기의 잘못된 본문은 400과 문구. 원문 같은 모르는 칸도 받지 않는다', async () => {
      await fails(lookup([]), 400, '맞춰 볼 내역이 없어요.')
      await fails(http().post('/api/transactions/lookup').send({}), 400, '맞춰 볼 내역이 없어요.')
      await fails(lookup(Array.from({ length: 51 }, () => draft())), 400, '한 번에 50건까지 할 수 있어요.')
      await fails(lookup([draft(), draft({ amount: 0 })]), 400, '금액을 1원 이상 정수로 입력하세요.')
      await fails(lookup([draft({ date: '2026-02-30' })]), 400, '날짜를 확인하세요.')
      await fails(lookup([draft({ type: 'transfer' })]), 400, '수입인지 지출인지 고르세요.')
      await lookup([draft({ raw: '[Web발신] 신한카드 승인' })]).expect(400)
      await lookup(Array.from({ length: 50 }, () => draft())).expect(200)
    })

    it('한 번에 저장: 201로 만든 내역을 주고, 원래 내역 휴지통·금액 줄이기가 DB에 한 번에 들어간다', async () => {
      const dining = await categoryId('외식')
      const pay = await categoryId('급여', 'income')
      const toTrash = await addTransaction(coffee(dining, { date: '2026-11-20' }))
      const toReduce = await addTransaction(coffee(dining, { date: '2026-11-21', amount: 15_000 }))
      const res = await apply({
        create: [
          coffee(dining, { amount: 4_500, merchant: ' 스타벅스 강남 ', paymentMethod: '신한카드' }),
          coffee(pay, { type: 'income', amount: 3_000_000, merchant: '회사' }),
        ],
        trash: [toTrash.id],
        reduce: [{ id: toReduce.id, newAmount: 11_000 }],
      }).expect(201)
      const created: Transaction[] = res.body
      expect(created).toHaveLength(2)
      expect(created[0]).toMatchObject({ id: expect.stringMatching(UUID), amount: 4_500, merchant: '스타벅스 강남' })
      expect(created[1]).toMatchObject({ type: 'income', merchant: '회사' })

      const rows = await db.select().from(transactions)
      const row = (id: string) => rows.find((r) => r.id === id)!
      expect(row(created[0].id)).toMatchObject({ amount: 4_500, merchant: '스타벅스 강남', paymentMethod: '신한카드' })
      expect(row(toTrash.id).deletedAt).not.toBeNull()
      expect(row(toReduce.id)).toMatchObject({ amount: 11_000, deletedAt: null })
      expect((await trash()).map((t) => t.id)).toEqual([toTrash.id])
      expect((await entries('2026-11')).map((e) => e.id).sort()).toEqual(
        [created[0].id, created[1].id, toReduce.id].sort(),
      )
    })

    it('하나라도 틀리면 아무것도 바꾸지 않고 400·404와 문구', async () => {
      const dining = await categoryId('외식')
      const original = await addTransaction(coffee(dining))
      const snapshot = async () =>
        (await db.select().from(transactions)).map((r) => ({ ...r })).sort((a, b) => (a.id < b.id ? -1 : 1))
      const before = await snapshot()
      const cases: [object, number, string][] = [
        [{ create: [coffee(dining), coffee('nope')], trash: [original.id] }, 400, '카테고리를 고르세요.'],
        [{ create: [coffee(dining)], trash: [MISSING_ID] }, 404, '없는 내역입니다.'],
        [{ create: [coffee(dining)], trash: ['nope'] }, 404, '없는 내역입니다.'],
        [{ create: [coffee(dining)], reduce: [{ id: original.id, newAmount: 0 }] }, 400, '금액을 1원 이상 정수로 입력하세요.'],
        [{ create: [coffee(dining)], reduce: [{ id: original.id, newAmount: 20_000 }] }, 400, '원래 내역이 바뀌었어요. 다시 해석해 주세요.'],
        [{ trash: [original.id], reduce: [{ id: original.id, newAmount: 1 }] }, 400, '같은 내역을 두 번 고를 수 없어요.'],
        [{ create: [{ ...coffee(dining), merchant: 1 }] }, 400, '가맹점을 확인하세요.'],
        [{}, 400, '저장할 내역을 고르세요.'],
        [{ create: Array.from({ length: 51 }, () => coffee(dining)) }, 400, '한 번에 50건까지 할 수 있어요.'],
      ]
      for (const [body, status, message] of cases) {
        await fails(apply(body), status, message)
        expect(await snapshot()).toEqual(before)
      }
      await http().post('/api/transactions/apply').set('content-type', 'text/plain').send('{}').expect(415)
    })

    it('한 번에 저장의 초안마다 고른 몫을 DB에 저장한다. 빠지면 공용, 목록 밖이면 400', async () => {
      const dining = await categoryId('외식')
      const created: Transaction[] = (
        await apply({ create: [coffee(dining, { owner: 'iseo' }), coffee(dining, { amount: 3_000 })] }).expect(201)
      ).body
      expect(created.map((t) => t.owner)).toEqual(['iseo', 'shared'])
      const rows = await db.select({ id: transactions.id, owner: transactions.owner }).from(transactions)
      expect(created.map((t) => rows.find((r) => r.id === t.id)?.owner)).toEqual(['iseo', 'shared'])
      await fails(apply({ create: [coffee(dining, { owner: 'x' as 'iseo' })] }), 400, '누구 몫인지 고르세요.')
      expect(await db.$count(transactions)).toBe(2)
    })
  })

  describe('월 내역의 달', () => {
    it('형식이 틀리거나 없는 달은 400 날짜를 확인하세요', async () => {
      for (const month of ['2026-13', '2026-00', '2026-1', '26-11', 'abc', '2026-11-01']) {
        await fails(http().get('/api/entries').query({ month }), 400, '날짜를 확인하세요.')
      }
      await fails(http().get('/api/entries'), 400, '날짜를 확인하세요.')
      await fails(http().get('/api/entries?month=2026-11&month=2026-12'), 400, '날짜를 확인하세요.')
    })
  })

  describe('검색', () => {
    const search = (q: string) => http().get('/api/transactions/search').query({ q })
    const found = async (q: string) =>
      ((await search(q).expect(200)).body as { items: MonthEntry[] }).items.map((e) => e.id)

    it('모든 달에서 메모·결제수단·분류 이름·금액(쉼표 허용)으로 찾아 { items, total }을 준다. 휴지통은 빼고', async () => {
      const dining = await categoryId('외식')
      const food = await categoryId('식비')
      const base = { type: 'expense' as const, paymentMethod: null, memo: null }
      const market = await addTransaction({
        ...base,
        amount: 12_000,
        date: '2025-08-15',
        categoryId: food,
        paymentMethod: '현금',
        memo: '마트 장보기',
      })
      const lunch = await addTransaction({
        ...base,
        amount: 12_000,
        date: '2026-11-28',
        categoryId: dining,
        paymentMethod: '신한카드',
        memo: '점심',
      })
      const groceries = await addTransaction({
        ...base,
        amount: 30_000,
        date: '2026-10-03',
        categoryId: food,
        paymentMethod: '신한카드',
      })
      const trashed = await addTransaction({ ...base, amount: 8_000, date: '2026-11-20', categoryId: dining, memo: '점심' })
      await http().delete(`/api/transactions/${trashed.id}`).expect(204)

      expect((await search('점심').expect(200)).body).toEqual({
        items: [{ ...lunch, planned: false }],
        total: 1,
      })
      expect(await found('신한')).toEqual([lunch.id, groceries.id])
      expect(await found('외식')).toEqual([lunch.id])
      expect(await found('12,000')).toEqual([lunch.id, market.id])
      expect(await found(' 장보기 ')).toEqual([market.id])
      expect((await search('없는 말').expect(200)).body).toEqual({ items: [], total: 0 })
    })

    it('가맹점으로도 찾는다(대소문자 무시)', async () => {
      const dining = await categoryId('외식')
      const base = { type: 'expense' as const, categoryId: dining, paymentMethod: null, memo: null }
      const coffee = await addTransaction({ ...base, amount: 4_500, date: '2026-11-03', merchant: 'Starbucks 강남점' })
      await addTransaction({ ...base, amount: 4_500, date: '2026-11-04', memo: '커피' })
      expect(await found('starbucks')).toEqual([coffee.id])
      expect(await found('강남점')).toEqual([coffee.id])
    })

    it('결과는 DB에서 읽어 최대 200건(거래일이 늦은 것부터)이고 total은 맞는 내역 전체 수', async () => {
      const dining = await categoryId('외식')
      const stamp = new Date(Date.UTC(2026, 10, 1))
      await db.insert(transactions).values(
        Array.from({ length: 201 }, (_, i) => ({
          id: randomUUID(),
          type: 'expense' as const,
          amount: 1_000 + i,
          date: new Date(Date.UTC(2026, 0, 1 + i)).toISOString().slice(0, 10),
          categoryId: dining,
          memo: '장보기',
          createdAt: stamp,
          updatedAt: stamp,
        })),
      )
      const { items, total }: { items: MonthEntry[]; total: number } = (await search('장보기').expect(200)).body
      expect(total).toBe(201)
      expect(items).toHaveLength(200)
      expect(items[0]).toMatchObject({ date: '2026-07-20', amount: 1_200, planned: false })
      expect(items[199].date).toBe('2026-01-02')
    })

    it('예정 표시는 월 목록과 같고, 저장 안 된 예정 회차는 찾지 않는다', async () => {
      const pay = await categoryId('급여', 'income')
      const salary: TransactionInput = {
        type: 'income',
        amount: 3_500_000,
        date: '2026-09-25',
        categoryId: pay,
        paymentMethod: null,
        memo: '월급',
      }
      const rule: RecurringRule = (
        await http()
          .post('/api/recurring-rules')
          .send({ frequency: 'monthly', endMonth: null, transaction: salary })
          .expect(201)
      ).body
      // 12월 회차는 '이 내역만'으로 미리 고쳐 저장해 둔 예정 회차
      await http()
        .put(`/api/recurring-rules/${rule.id}/occurrences/2026-12-25`)
        .send({ ...salary, date: '2026-12-25' })
        .expect(200)
      const { items, total }: { items: MonthEntry[]; total: number } = (await search('월급').expect(200)).body
      expect(total).toBe(4)
      expect(items.map((e) => [e.date, e.planned])).toEqual([
        ['2026-12-25', true],
        ['2026-11-25', false],
        ['2026-10-25', false],
        ['2026-09-25', false],
      ])
      expect(items.every((e) => UUID.test(e.id))).toBe(true)
      expect(items[0]).toEqual((await entries('2026-12'))[0])
    })

    it('검색어가 없거나 비었거나(공백만) 여러 개면 400 검색어를 입력하세요, 50자를 넘으면 400', async () => {
      await fails(http().get('/api/transactions/search'), 400, '검색어를 입력하세요.')
      for (const q of ['', '   ']) await fails(search(q), 400, '검색어를 입력하세요.')
      await fails(http().get('/api/transactions/search?q=a&q=b'), 400, '검색어를 입력하세요.')
      await fails(search('가'.repeat(51)), 400, '검색어는 50자까지 쓸 수 있어요.')
      expect((await search(` ${'가'.repeat(50)} `).expect(200)).body).toEqual({ items: [], total: 0 })
    })
  })

  describe('반복', () => {
    let pay: string
    let rule: RecurringRule
    const salary = (): TransactionInput => ({
      type: 'income',
      amount: 3_500_000,
      date: '2026-09-25',
      categoryId: pay,
      paymentMethod: null,
      memo: '월급',
    })
    const content = (): RuleContent => {
      const { date: _date, ...rest } = salary()
      return rest
    }
    const rules = (path = '') => `/api/recurring-rules${path}`
    const listRules = async (): Promise<RecurringRule[]> => (await http().get(rules()).expect(200)).body
    const amountIn = async (month: string) => (await entries(month))[0]?.amount

    beforeEach(async () => {
      pay = await categoryId('급여', 'income')
      const res = await http()
        .post(rules())
        .send({ frequency: 'monthly', endMonth: null, transaction: salary() })
        .expect(201)
      rule = res.body
    })

    it('지난 날짜로 만들면 오늘까지의 회차는 저장되고, 다음 달부터는 예정으로 보인다', async () => {
      expect(rule).toMatchObject({
        id: expect.stringMatching(UUID),
        frequency: 'monthly',
        anchorDate: '2026-09-25',
        endMonth: null,
        values: [{ from: '2026-09-25', amount: 3_500_000, memo: '월급', categoryId: pay }],
      })
      expect(await listRules()).toEqual([rule])
      expect(await entries('2026-11')).toEqual([
        expect.objectContaining({
          id: expect.stringMatching(UUID),
          date: '2026-11-25',
          occurrenceDate: '2026-11-25',
          recurringRuleId: rule.id,
          planned: false,
        }),
      ])
      expect(await entries('2026-09')).toHaveLength(1)
      expect(await entries('2026-08')).toHaveLength(0)
      expect(await entries('2026-12')).toEqual([
        expect.objectContaining({ id: `rule:${rule.id}:2026-12-25`, planned: true, date: '2026-12-25' }),
      ])
      expect(await db.$count(transactions)).toBe(3) // 9·10·11월만 저장
    })

    it('월 내역을 불러올 때 날짜가 된 회차를 채운다', async () => {
      today = '2026-12-26'
      expect(await entries('2026-12')).toEqual([
        expect.objectContaining({ id: expect.stringMatching(UUID), date: '2026-12-25', planned: false }),
      ])
      expect(await db.$count(transactions)).toBe(4)
    })

    it('이 내역만: 저장된 회차는 그것만 바뀌고, 예정 회차는 고친 값으로 미리 저장되어 여전히 예정', async () => {
      const res = await http()
        .put(rules(`/${rule.id}/occurrences/2026-10-25`))
        .send({ ...salary(), date: '2026-10-24', amount: 4_000_000 })
        .expect(200)
      expect(res.body).toMatchObject({ date: '2026-10-24', occurrenceDate: '2026-10-25', amount: 4_000_000 })
      expect(await amountIn('2026-11')).toBe(3_500_000)

      await http()
        .put(rules(`/${rule.id}/occurrences/2027-01-25`))
        .send({ ...salary(), date: '2027-02-01', amount: 4_000_000 })
        .expect(200)
      expect(await entries('2027-01')).toEqual([])
      const feb = await entries('2027-02')
      expect(feb).toHaveLength(2)
      expect(feb).toEqual(
        expect.arrayContaining([
          expect.objectContaining({ date: '2027-02-01', amount: 4_000_000, planned: true }),
          expect.objectContaining({ date: '2027-02-25', amount: 3_500_000, planned: true }),
        ]),
      )
    })

    it('이후 모두: 그 회차부터 저장·예정이 모두 바뀌고 이전은 그대로, 이력이 하나 는다', async () => {
      await http()
        .put(rules(`/${rule.id}/occurrences/2026-11-25`))
        .send({ ...salary(), date: '2026-11-21', amount: 1 })
        .expect(200)
      const res = await http()
        .put(rules(`/${rule.id}/from/2026-10-25`))
        .send({ ...content(), amount: 3_800_000 })
        .expect(200)
      const updated: RecurringRule = res.body
      expect(updated.values.map((v) => [v.from, v.amount])).toEqual([
        ['2026-09-25', 3_500_000],
        ['2026-10-25', 3_800_000],
      ])
      expect(await listRules()).toEqual([updated])
      expect(await amountIn('2026-09')).toBe(3_500_000)
      expect(await amountIn('2026-10')).toBe(3_800_000)
      expect((await entries('2026-11'))[0]).toMatchObject({ amount: 3_800_000, date: '2026-11-21' })
      expect(await amountIn('2027-05')).toBe(3_800_000)
    })

    it('이력이 바뀌면 DB 이력 줄도 바뀐 대로: 앞쪽에서 다시 하면 뒤 줄이 지워지고, 다른 반복의 줄은 그대로', async () => {
      const valueRows = async (ruleId: string) =>
        (
          await db.execute(
            sql`select "from"::text as "from", amount from recurring_rule_values
                where rule_id = ${ruleId} order by "from"`,
          )
        ).rows
      const other: RecurringRule = (
        await http()
          .post(rules())
          .send({ frequency: 'monthly', endMonth: null, transaction: { ...salary(), date: '2026-10-10' } })
          .expect(201)
      ).body
      const at = (from: string, amount: number) => ({ from, amount })

      await http().put(rules(`/${rule.id}/from/2027-03-25`)).send({ ...content(), amount: 3_800_000 }).expect(200)
      await http().put(rules(`/${other.id}/from/2027-03-10`)).send({ ...content(), amount: 1 }).expect(200)
      expect(await valueRows(rule.id)).toEqual([at('2026-09-25', 3_500_000), at('2027-03-25', 3_800_000)])

      // 앞쪽(12월)에서 다시 하면 3월 이력은 덮여 없어진다
      await http().put(rules(`/${rule.id}/from/2026-12-25`)).send({ ...content(), amount: 3_600_000 }).expect(200)
      expect(await valueRows(rule.id)).toEqual([at('2026-09-25', 3_500_000), at('2026-12-25', 3_600_000)])
      expect(await amountIn('2027-04')).toBe(3_600_000)

      // 12월 회차부터 지우면 12월 이력도 없어지고 11월로 끝난다
      await http().delete(rules(`/${rule.id}/occurrences/2026-12-25`)).expect(204)
      expect(await valueRows(rule.id)).toEqual([at('2026-09-25', 3_500_000)])
      expect((await listRules()).find((r) => r.id === rule.id)?.endMonth).toBe('2026-11')

      expect(await valueRows(other.id)).toEqual([at('2026-10-10', 3_500_000), at('2027-03-10', 1)])
    })

    it('반복 항목의 몫: 만들기·이후 모두·이 내역만·반복 고치기가 DB에 저장되고, 회차는 그 회차 날짜의 몫을 따른다', async () => {
      const ownerRows = async (ruleId: string) =>
        (
          await db.execute(
            sql`select "from"::text as "from", owner::text as owner from recurring_rule_values
                where rule_id = ${ruleId} order by "from"`,
          )
        ).rows
      const occurrenceOwners = async (ruleId: string) =>
        (
          await db.execute(
            sql`select occurrence_date::text as occurrence_date, owner::text as owner from transactions
                where recurring_rule_id = ${ruleId} order by occurrence_date`,
          )
        ).rows
      // 몫을 보내지 않은 반복(beforeEach)은 공용
      expect(rule.values[0].owner).toBe('shared')
      expect(await ownerRows(rule.id)).toEqual([{ from: '2026-09-25', owner: 'shared' }])

      const jinwoo: RecurringRule = (
        await http()
          .post(rules())
          .send({ frequency: 'monthly', endMonth: null, transaction: { ...salary(), date: '2026-10-10', owner: 'jinwoo' } })
          .expect(201)
      ).body
      expect(jinwoo.values[0].owner).toBe('jinwoo')
      expect(await ownerRows(jinwoo.id)).toEqual([{ from: '2026-10-10', owner: 'jinwoo' }])
      // 채운 회차(10·11월)와 예정 회차(12월)가 진우 몫
      expect(await occurrenceOwners(jinwoo.id)).toEqual([
        { occurrence_date: '2026-10-10', owner: 'jinwoo' },
        { occurrence_date: '2026-11-10', owner: 'jinwoo' },
      ])
      const ofJinwoo = async (month: string) => (await entries(month)).filter((e) => e.recurringRuleId === jinwoo.id)
      expect(await ofJinwoo('2026-12')).toEqual([expect.objectContaining({ planned: true, owner: 'jinwoo' })])

      // 이 내역만: 11월 회차만 공용으로
      await http()
        .put(rules(`/${jinwoo.id}/occurrences/2026-11-10`))
        .send({ ...salary(), date: '2026-11-10', owner: 'shared' })
        .expect(200)
      // 이후 모두: 2027-01 회차부터 이서 몫(그 앞은 그대로)
      const changed: RecurringRule = (
        await http()
          .put(rules(`/${jinwoo.id}/from/2027-01-10`))
          .send({ ...content(), owner: 'iseo' })
          .expect(200)
      ).body
      expect(changed.values.map((v) => [v.from, v.owner])).toEqual([
        ['2026-10-10', 'jinwoo'],
        ['2027-01-10', 'iseo'],
      ])
      expect(await ownerRows(jinwoo.id)).toEqual([
        { from: '2026-10-10', owner: 'jinwoo' },
        { from: '2027-01-10', owner: 'iseo' },
      ])
      expect(await occurrenceOwners(jinwoo.id)).toEqual([
        { occurrence_date: '2026-10-10', owner: 'jinwoo' },
        { occurrence_date: '2026-11-10', owner: 'shared' },
      ])
      expect(await ofJinwoo('2026-12')).toEqual([expect.objectContaining({ owner: 'jinwoo' })])
      expect(await ofJinwoo('2027-02')).toEqual([expect.objectContaining({ owner: 'iseo' })])
      // 반복 고치기의 내용에 몫이 없으면(예전 화면) 다음 회차의 몫을 그대로 둔다
      await http()
        .patch(rules(`/${jinwoo.id}`))
        .send({ content: { ...content(), amount: 1_000 }, endMonth: null })
        .expect(200)
      expect(await ownerRows(jinwoo.id)).toEqual([
        { from: '2026-10-10', owner: 'jinwoo' },
        { from: '2026-12-10', owner: 'jinwoo' },
      ])
      // 날짜가 되어 서버가 채운 회차도 그 몫(DB에서 다시 읽어도)
      today = '2026-12-11'
      expect(await ofJinwoo('2026-12')).toEqual([expect.objectContaining({ planned: false, owner: 'jinwoo' })])
      expect((await occurrenceOwners(jinwoo.id)).at(-1)).toEqual({ occurrence_date: '2026-12-10', owner: 'jinwoo' })
      expect(
        (await db.select({ owner: recurringRuleValues.owner }).from(recurringRuleValues)).map((r) => r.owner).sort(),
      ).toEqual(['jinwoo', 'jinwoo', 'shared'])

      await fails(
        http().put(rules(`/${jinwoo.id}/from/2027-01-10`)).send({ ...content(), owner: 'mom' }),
        400,
        '누구 몫인지 고르세요.',
      )
      await fails(
        http()
          .post(rules())
          .send({ frequency: 'monthly', endMonth: null, transaction: { ...salary(), owner: 'mom' } }),
        400,
        '누구 몫인지 고르세요.',
      )
    })

    it('반복 항목의 지출 1건 합계 제외: 만들기·이후 모두가 DB에 저장되고, 회차는 그 회차 날짜의 값을 따른다', async () => {
      const food = await categoryId('식비')
      const rent: TransactionInput = {
        type: 'expense',
        amount: 500_000,
        date: '2026-10-05',
        categoryId: food,
        paymentMethod: null,
        memo: '대신 낸 월세',
      }
      const created: RecurringRule = (
        await http()
          .post(rules())
          .send({ frequency: 'monthly', endMonth: null, transaction: { ...rent, excludeFromTotal: true } })
          .expect(201)
      ).body
      expect(created.values[0].excludeFromTotal).toBe(true)
      const valueRows = async () =>
        (
          await db.execute(
            sql`select "from"::text as "from", exclude_from_total as excluded from recurring_rule_values
                where rule_id = ${created.id} order by "from"`,
          )
        ).rows
      const occurrenceRows = async () =>
        (
          await db.execute(
            sql`select occurrence_date::text as d, exclude_from_total as excluded from transactions
                where recurring_rule_id = ${created.id} order by occurrence_date`,
          )
        ).rows
      expect(await valueRows()).toEqual([{ from: '2026-10-05', excluded: true }])
      expect(await occurrenceRows()).toEqual([
        { d: '2026-10-05', excluded: true },
        { d: '2026-11-05', excluded: true },
      ])
      const ofRent = async (month: string) => (await entries(month)).filter((e) => e.recurringRuleId === created.id)
      expect(await ofRent('2026-12')).toEqual([expect.objectContaining({ planned: true, excludeFromTotal: true })])

      // 이후 모두: 11월 회차부터 합계에 넣는다(10월은 그대로)
      const { date: _date, ...rentContent } = rent
      await http()
        .put(rules(`/${created.id}/from/2026-11-05`))
        .send({ ...rentContent, excludeFromTotal: false })
        .expect(200)
      expect(await valueRows()).toEqual([
        { from: '2026-10-05', excluded: true },
        { from: '2026-11-05', excluded: false },
      ])
      expect(await occurrenceRows()).toEqual([
        { d: '2026-10-05', excluded: true },
        { d: '2026-11-05', excluded: false },
      ])
      expect(await ofRent('2026-12')).toEqual([expect.objectContaining({ planned: true, excludeFromTotal: false })])
    })

    it('삭제 미리보기와 삭제: 그 회차부터 끝나고 저장된 이후 내역은 휴지통으로', async () => {
      expect(
        (await http().get(rules(`/${rule.id}/occurrences/2026-10-25/delete-preview`)).expect(200)).body,
      ).toEqual({ first: false, endMonth: '2026-09', recordedCount: 2 })
      expect(
        (await http().get(rules(`/${rule.id}/occurrences/2026-09-25/delete-preview`)).expect(200)).body,
      ).toEqual({ first: true, endMonth: null, recordedCount: 3 })

      const res = await http().delete(rules(`/${rule.id}/occurrences/2026-10-25`)).expect(204)
      expect(res.text).toBe('')
      expect(await entries('2026-09')).toHaveLength(1)
      expect(await entries('2026-10')).toHaveLength(0)
      expect(await entries('2026-12')).toHaveLength(0)
      expect((await listRules())[0].endMonth).toBe('2026-09')
    })

    it('삭제: 첫 회차면 반복 항목과 내역이 모두 없어진다', async () => {
      await http().delete(rules(`/${rule.id}/occurrences/2026-09-25`)).expect(204)
      expect(await listRules()).toEqual([])
      expect(await entries('2026-11')).toHaveLength(0)
      expect(await entries('2026-12')).toHaveLength(0)
    })

    it('반복 고치기: 내용은 다음 회차부터, 종료 뒤로는 없다. 종료는 다음 회차 달보다 이를 수 없다', async () => {
      const res = await http()
        .patch(rules(`/${rule.id}`))
        .send({ content: { ...content(), amount: 3_700_000 }, endMonth: '2027-06' })
        .expect(200)
      expect(res.body).toMatchObject({ id: rule.id, endMonth: '2027-06' })
      expect(await amountIn('2026-11')).toBe(3_500_000)
      expect(await amountIn('2026-12')).toBe(3_700_000)
      expect(await amountIn('2027-06')).toBe(3_700_000)
      expect(await entries('2027-07')).toEqual([])

      await fails(
        http().patch(rules(`/${rule.id}`)).send({ content: null, endMonth: '2026-11' }),
        400,
        '종료는 다음 회차가 있는 달보다 이를 수 없어요.',
      )
      // 종료를 없애려면 endMonth: null을 보낸다. 빠뜨리면 종료가 사라지지 않게 막는다
      await http().patch(rules(`/${rule.id}`)).send({ content: null }).expect(400)
      await http().patch(rules(`/${rule.id}`)).send({ content: null, endMonth: null }).expect(200)
      expect((await listRules())[0].endMonth).toBeNull()
    })

    it('반복 끝내기와 목록에서 지우기', async () => {
      await fails(http().delete(rules(`/${rule.id}`)), 400, '진행 중인 자동 기록은 자동 기록 끝내기로 끝내세요.')
      const ended = await http().post(rules(`/${rule.id}/end`)).send({}).expect(204)
      expect(ended.text).toBe('')
      expect(await entries('2026-11')).toHaveLength(1)
      expect(await entries('2026-12')).toHaveLength(0)
      await fails(http().post(rules(`/${rule.id}/end`)).send({}), 400, '이미 끝난 자동 기록이에요.')
      await fails(
        http().patch(rules(`/${rule.id}`)).send({ content: null, endMonth: null }),
        400,
        '이미 끝난 자동 기록이에요.',
      )

      await http().delete(rules(`/${rule.id}`)).expect(204)
      expect(await listRules()).toEqual([])
      // 이미 기록된 내역은 남고, 어느 반복에서 왔는지도 그대로다
      expect((await entries('2026-11'))[0].recurringRuleId).toBe(rule.id)
    })

    it('휴지통에 간 회차는 이 내역만으로 되살리지 않는다(서버 오류가 아니라 400)', async () => {
      const [nov] = await entries('2026-11')
      await http().delete(`/api/transactions/${nov.id}`).expect(204)
      await fails(
        http()
          .put(rules(`/${rule.id}/occurrences/2026-11-25`))
          .send({ ...salary(), date: '2026-11-25', amount: 9 }),
        400,
        '이미 지워진 내역입니다.',
      )
      expect(await entries('2026-11')).toEqual([])
      expect(await db.$count(transactions)).toBe(3)
    })

    it('여러 건 지우기: 저장된 회차는 그 회차만 휴지통으로 가고 다시 채우지 않는다. 예정 회차 id는 건너뛴다. 되살리면 다시 보인다', async () => {
      const [nov] = await entries('2026-11')
      await http()
        .post('/api/transactions/delete')
        .send({ ids: [nov.id, `rule:${rule.id}:2026-12-25`] })
        .expect(204)
      expect(await entries('2026-11')).toEqual([])
      const { planned: _planned, ...stored } = nov
      expect((await http().get('/api/transactions/trash').expect(200)).body).toEqual([
        { ...stored, deletedAt: expect.any(String) },
      ])
      // 반복은 계속된다. 날짜가 된 12월 회차는 채우고, 지운 11월 회차는 다시 만들지 않는다
      today = '2026-12-26'
      expect(await entries('2026-12')).toEqual([
        expect.objectContaining({ date: '2026-12-25', recurringRuleId: rule.id, planned: false }),
      ])
      expect(await entries('2026-11')).toEqual([])
      expect(await db.$count(transactions)).toBe(4)

      await http().post('/api/transactions/restore').send({ ids: [nov.id] }).expect(204)
      expect(await entries('2026-11')).toEqual([nov])
      expect(await db.$count(transactions)).toBe(4)
    })

    describe('이 회차만 건너뛰기', () => {
      const skip = (date: string, id = rule.id) => http().post(rules(`/${id}/occurrences/${date}/skip`)).send({})
      const trash = async (): Promise<Transaction[]> =>
        (await http().get('/api/transactions/trash').expect(200)).body
      /** DB에 저장된 그 회차 줄(휴지통 포함) */
      const occurrenceRows = async (date: string) =>
        (
          await db.execute(
            sql`select id, amount, deleted_at is not null as trashed from transactions
                where recurring_rule_id = ${rule.id} and occurrence_date = ${date}`,
          )
        ).rows

      it('저장된 회차: 200으로 휴지통에 간 그 내역을 준다. 반복은 이어지고, 채우기가 다시 만들지 않으며, 되살리면 다시 보인다', async () => {
        const [nov] = await entries('2026-11')
        const { planned: _planned, ...stored } = nov
        const res = await skip('2026-11-25').expect(200)
        const skipped: Transaction = res.body
        expect(skipped).toEqual({ ...stored, deletedAt: expect.any(String) })
        expect(await entries('2026-11')).toEqual([])
        expect(await trash()).toEqual([skipped])
        expect(await occurrenceRows('2026-11-25')).toEqual([{ id: nov.id, amount: 3_500_000, trashed: true }])
        // 반복 항목은 그대로다
        expect(await listRules()).toEqual([rule])
        // 다시 눌러도(다른 기기) 200으로 같은 내역
        expect((await skip('2026-11-25').expect(200)).body).toEqual(skipped)

        // 날짜가 된 12월 회차는 채우고, 건너뛴 11월 회차는 다시 만들지 않는다
        today = '2026-12-26'
        expect(await entries('2026-12')).toEqual([
          expect.objectContaining({ date: '2026-12-25', recurringRuleId: rule.id, planned: false }),
        ])
        expect(await entries('2026-11')).toEqual([])
        expect(await db.$count(transactions)).toBe(4)

        await http().post('/api/transactions/restore').send({ ids: [nov.id] }).expect(204)
        expect(await entries('2026-11')).toEqual([nov])
        expect(await trash()).toEqual([])
      })

      it('예정 회차: 그 회차 내용으로 만들어 바로 휴지통에 넣는다. 날짜가 와도 채우지 않고, 되살리면 예정으로 보인다', async () => {
        const res = await skip('2026-12-25').expect(200)
        const skipped: Transaction = res.body
        expect(skipped).toEqual({
          id: expect.stringMatching(UUID),
          type: 'income',
          amount: 3_500_000,
          date: '2026-12-25',
          categoryId: pay,
          paymentMethod: null,
          memo: '월급',
          merchant: null,
          owner: 'shared',
          excludeFromTotal: false,
          recurringRuleId: rule.id,
          occurrenceDate: '2026-12-25',
          createdAt: expect.any(String),
          updatedAt: expect.any(String),
          deletedAt: expect.any(String),
        })
        expect(await entries('2026-12')).toEqual([])
        expect(await entries('2027-01')).toEqual([expect.objectContaining({ date: '2027-01-25', planned: true })])
        expect(await trash()).toEqual([skipped])
        // DB에 휴지통 줄로 남는다
        expect(await occurrenceRows('2026-12-25')).toEqual([{ id: skipped.id, amount: 3_500_000, trashed: true }])
        expect(await listRules()).toEqual([rule])

        // 되살리면 날짜가 오기 전이라 예정으로 보인다
        await http().post('/api/transactions/restore').send({ ids: [skipped.id] }).expect(204)
        expect(await entries('2026-12')).toEqual([
          expect.objectContaining({ id: skipped.id, date: '2026-12-25', planned: true }),
        ])
        // 다시 건너뛰면 같은 줄이 휴지통으로 간다(새로 만들지 않는다)
        expect((await skip('2026-12-25').expect(200)).body).toMatchObject({ id: skipped.id })

        // 날짜가 와도 채우기가 다시 만들지 않는다(9·10·11월 + 건너뛴 12월 줄 하나)
        today = '2026-12-26'
        expect(await entries('2026-12')).toEqual([])
        expect(await occurrenceRows('2026-12-25')).toEqual([{ id: skipped.id, amount: 3_500_000, trashed: true }])
        expect(await db.$count(transactions)).toBe(4)
      })

      it('없는 반복 항목은 404, 회차가 아닌 날짜는 400, 형식이 틀린 날짜는 400 날짜를 확인하세요, JSON이 아니면 415', async () => {
        for (const id of [MISSING_ID, 'nope']) {
          await fails(skip('2026-11-25', id), 404, '없는 자동 기록입니다.')
        }
        await fails(skip('2026-11-24'), 400, '자동 기록 회차가 아닙니다.')
        await fails(skip('2026-08-25'), 400, '자동 기록 회차가 아닙니다.')
        for (const date of ['2026-02-30', '2026-1-25', '20261025', 'abc']) {
          await fails(skip(date), 400, '날짜를 확인하세요.')
        }
        await http()
          .post(rules(`/${rule.id}/occurrences/2026-11-25/skip`))
          .set('content-type', 'text/plain')
          .send('{}')
          .expect(415)
        expect(await trash()).toEqual([])
        expect(await db.$count(transactions)).toBe(3)
      })
    })

    it('회차가 아닌 날짜는 400, 형식이 틀린 날짜는 400 날짜를 확인하세요', async () => {
      await fails(http().delete(rules(`/${rule.id}/occurrences/2026-10-24`)), 400, '자동 기록 회차가 아닙니다.')
      const badDates = ['2026-02-30', '2026-1-25', '20261025', 'abc']
      for (const date of badDates) {
        await fails(
          http().put(rules(`/${rule.id}/occurrences/${date}`)).send(salary()),
          400,
          '날짜를 확인하세요.',
        )
        await fails(
          http().put(rules(`/${rule.id}/from/${date}`)).send(content()),
          400,
          '날짜를 확인하세요.',
        )
        await fails(
          http().get(rules(`/${rule.id}/occurrences/${date}/delete-preview`)),
          400,
          '날짜를 확인하세요.',
        )
        await fails(http().delete(rules(`/${rule.id}/occurrences/${date}`)), 400, '날짜를 확인하세요.')
      }
    })

    it('없는 반복 항목은 404', async () => {
      for (const id of [MISSING_ID, 'nope']) {
        const missing = '없는 자동 기록입니다.'
        await fails(http().put(rules(`/${id}/occurrences/2026-10-25`)).send(salary()), 404, missing)
        await fails(http().put(rules(`/${id}/from/2026-10-25`)).send(content()), 404, missing)
        await fails(http().get(rules(`/${id}/occurrences/2026-10-25/delete-preview`)), 404, missing)
        await fails(http().delete(rules(`/${id}/occurrences/2026-10-25`)), 404, missing)
        await fails(http().patch(rules(`/${id}`)).send({ content: null, endMonth: null }), 404, missing)
        await fails(http().post(rules(`/${id}/end`)).send({}), 404, missing)
        await fails(http().delete(rules(`/${id}`)), 404, missing)
      }
    })

    it('잘못된 등록은 400과 장부 코어와 같은 문구', async () => {
      const cases: [object, string][] = [
        [{ frequency: 'weekly', endMonth: null, transaction: salary() }, '기록 주기를 고르세요.'],
        [{ frequency: 'monthly', endMonth: '2026-13', transaction: salary() }, '날짜를 확인하세요.'],
        [{ frequency: 'monthly', endMonth: '2026-08', transaction: salary() }, '종료는 시작보다 이를 수 없어요.'],
        [{ frequency: 'yearly', endMonth: '2027-07', transaction: salary() }, '매년 자동 기록의 종료는 연도로 고르세요.'],
        [
          { frequency: 'monthly', endMonth: null, transaction: { ...salary(), date: '2025-11-28' } },
          '첫 날짜는 1년 전까지 고를 수 있어요.',
        ],
        [
          { frequency: 'monthly', endMonth: null, transaction: { ...salary(), amount: 0 } },
          '금액을 1원 이상 정수로 입력하세요.',
        ],
      ]
      for (const [body, message] of cases) await fails(http().post(rules()).send(body), 400, message)
      await http().post(rules()).send({ frequency: 'monthly', endMonth: null }).expect(400)
      expect(await listRules()).toEqual([rule])
    })

    it('고정비로 세기: 빠지면 꺼짐, 켜고 끌 수 있고 빠뜨린 고치기는 그대로 둔다', async () => {
      expect(rule.fixedCost).toBe(false)
      const stored = async () => (await listRules()).find((r) => r.id === rule.id)?.fixedCost
      const patch = (body: object) => http().patch(rules(`/${rule.id}`)).send({ content: null, endMonth: null, ...body })
      await patch({ fixedCost: true }).expect(200)
      expect(await stored()).toBe(true)
      await patch({}).expect(200)
      expect(await stored()).toBe(true)
      await patch({ fixedCost: false }).expect(200)
      expect(await stored()).toBe(false)
      await fails(patch({ fixedCost: 'yes' }), 400, '고정비로 셀지 확인하세요.')
      const body = { frequency: 'monthly', endMonth: null, fixedCost: true, transaction: salary() }
      expect((await http().post(rules()).send(body).expect(201)).body.fixedCost).toBe(true)
    })

    it('매월 말일: 30일에 시작해도 31일까지 있는 달엔 31일, DB에 저장했다 다시 읽어도 말일이다', async () => {
      const body = {
        frequency: 'monthly',
        monthEnd: true,
        endMonth: null,
        transaction: { ...salary(), date: '2026-09-30', memo: '말일' },
      }
      const made: RecurringRule = (await http().post(rules()).send(body).expect(201)).body
      expect(made).toMatchObject({ anchorDate: '2026-09-30', monthEnd: true })
      expect((await listRules()).find((r) => r.id === made.id)).toMatchObject({ monthEnd: true })
      expect((await listRules()).find((r) => r.id === rule.id)).toMatchObject({ monthEnd: false })
      const ofMade = async (month: string) =>
        (await entries(month)).filter((e) => e.recurringRuleId === made.id).map((e) => `${e.date}:${e.planned}`)
      expect(await ofMade('2026-10')).toEqual(['2026-10-31:false'])
      expect(await ofMade('2026-11')).toEqual(['2026-11-30:true']) // 오늘(11-29) 뒤라 예정
      expect(await ofMade('2026-12')).toEqual(['2026-12-31:true'])

      await fails(
        http().post(rules()).send({ ...body, transaction: { ...salary(), date: '2026-09-29' } }),
        400,
        '말일 자동 기록은 첫 날짜를 그달 말일로 고르세요.',
      )
      await fails(http().post(rules()).send({ ...body, frequency: 'yearly' }), 400, '말일 자동 기록은 매월만 고를 수 있어요.')
      await http().post(rules()).send({ ...body, monthEnd: 'yes' }).expect(400)
      expect(await listRules()).toHaveLength(2)
    })

    it('일반 내역을 반복으로: 201로 반복 항목을 주고 그 내역이 첫 회차가 되며, 오늘까지 채운다', async () => {
      const tx = await addTransaction({ ...salary(), date: '2026-10-10', memo: null })
      const body = { frequency: 'monthly', endMonth: null, transaction: { ...salary(), date: '2026-10-10' } }
      const res = await http().post(`/api/transactions/${tx.id}/recurring`).send(body).expect(201)
      const made: RecurringRule = res.body
      expect(made).toMatchObject({ id: expect.stringMatching(UUID), anchorDate: '2026-10-10', endMonth: null })
      const ofMade = async (month: string) => (await entries(month)).filter((e) => e.recurringRuleId === made.id)
      expect(await ofMade('2026-10')).toEqual([
        expect.objectContaining({ id: tx.id, occurrenceDate: '2026-10-10', memo: '월급', planned: false }),
      ])
      expect(await ofMade('2026-11')).toEqual([expect.objectContaining({ date: '2026-11-10', planned: false })])
      expect(await ofMade('2026-12')).toEqual([expect.objectContaining({ date: '2026-12-10', planned: true })])

      await fails(http().post(`/api/transactions/${tx.id}/recurring`).send(body), 400, '이미 자동 기록 내역이에요.')
      await fails(http().post(`/api/transactions/${MISSING_ID}/recurring`).send(body), 404, '없는 내역입니다.')
      const other = await addTransaction({ ...salary(), date: '2026-11-01' })
      await fails(
        http()
          .post(`/api/transactions/${other.id}/recurring`)
          .send({ frequency: 'monthly', endMonth: '2026-08', transaction: { ...salary(), date: '2026-11-01' } }),
        400,
        '종료는 시작보다 이를 수 없어요.',
      )
      await http().post(`/api/transactions/${other.id}/recurring`).send({ frequency: 'monthly' }).expect(400)
      expect(await listRules()).toHaveLength(2)
    })

    it('반복 끄기(이 내역까지): 예정 회차면 그 회차까지 남고, 지난 회차면 앞으로의 예정만 없어진다', async () => {
      await http().post(rules(`/${rule.id}/occurrences/2027-01-25/end`)).send({}).expect(204)
      expect(await entries('2027-01')).toEqual([expect.objectContaining({ date: '2027-01-25', planned: true })])
      expect(await entries('2027-02')).toEqual([])

      await http().post(rules(`/${rule.id}/occurrences/2026-10-25/end`)).send({}).expect(204)
      expect(await entries('2026-11')).toEqual([expect.objectContaining({ date: '2026-11-25', planned: false })])
      expect(await entries('2026-12')).toEqual([])

      await fails(http().post(rules(`/${rule.id}/occurrences/2026-11-25/end`)).send({}), 400, '이미 끝난 자동 기록이에요.')
      await fails(
        http().post(rules(`/${MISSING_ID}/occurrences/2026-11-25/end`)).send({}),
        404,
        '없는 자동 기록입니다.',
      )
      await fails(http().post(rules(`/${rule.id}/occurrences/2026-02-30/end`)).send({}), 400, '날짜를 확인하세요.')
    })
  })

  describe('분류 삭제', () => {
    it('쓰는 곳을 세고, 옮길 분류를 고르면 내역·휴지통·반복 이력을 옮긴 뒤 지운다', async () => {
      const dining = await categoryId('외식')
      const food = await categoryId('식비')
      const other = await categoryId('기타')
      const pay = await categoryId('급여', 'income')
      const lunch: TransactionInput = {
        type: 'expense',
        amount: 12_000,
        date: '2026-11-28',
        categoryId: dining,
        paymentMethod: null,
        memo: null,
      }
      const { date: _date, ...lunchContent } = lunch
      await addTransaction(lunch)
      const trashed = await addTransaction(lunch)
      await http().delete(`/api/transactions/${trashed.id}`).expect(204)
      const created = await http()
        .post('/api/recurring-rules')
        .send({ frequency: 'monthly', endMonth: null, transaction: { ...lunch, date: '2026-10-28' } })
        .expect(201)
      const rule: RecurringRule = created.body
      await http()
        .put(`/api/recurring-rules/${rule.id}/from/2026-12-28`)
        .send({ ...lunchContent, categoryId: food })
        .expect(200)

      expect((await http().get(`/api/categories/${dining}/references`).expect(200)).body).toEqual({
        transactions: 3,
        rules: 1,
      })
      await fails(http().delete(`/api/categories/${dining}`), 400, '옮길 카테고리를 고르세요.')
      for (const moveTo of [pay, dining, 'nope']) {
        await fails(
          http().delete(`/api/categories/${dining}`).query({ moveTo }),
          400,
          '같은 유형의 다른 카테고리를 고르세요.',
        )
      }

      const res = await http().delete(`/api/categories/${dining}`).query({ moveTo: other }).expect(204)
      expect(res.text).toBe('')
      const left: Category[] = (await http().get('/api/categories').expect(200)).body
      expect(left.some((c) => c.id === dining)).toBe(false)
      const nov = await entries('2026-11')
      expect(nov).toHaveLength(2)
      expect(nov.every((e) => e.categoryId === other)).toBe(true)
      expect((await entries('2026-10'))[0].categoryId).toBe(other)
      const [moved] = (await http().get('/api/recurring-rules').expect(200)).body as RecurringRule[]
      expect(moved.values.map((v) => v.categoryId)).toEqual([other, food])
      expect((await http().get(`/api/categories/${other}/references`).expect(200)).body).toEqual({
        transactions: 3,
        rules: 1,
      })
      // 휴지통 내역도 옮겨져 있다
      expect(await db.$count(transactions, eq(transactions.categoryId, other))).toBe(4)
    })

    it('쓰지 않는 분류는 옮길 분류 없이 지우고, 없는 분류는 404', async () => {
      const education = await categoryId('교육')
      await http().delete(`/api/categories/${education}`).expect(204)
      const left: Category[] = (await http().get('/api/categories').expect(200)).body
      expect(left.some((c) => c.name === '교육')).toBe(false)
      for (const id of [MISSING_ID, 'nope']) {
        await fails(http().delete(`/api/categories/${id}`), 404, '없는 카테고리입니다.')
      }
    })
  })

  describe('분배', () => {
    const allocationOf = async (month: string) =>
      (await http().get(`/api/allocations/${month}`).expect(200)).body
    /** 다섯 줄 분배 */
    const lines = (shared: number, jinwoo = 0, iseo = 0, fixed = 0, saving = 0): AllocationLine[] => [
      { line: 'shared', amount: shared, daily: true },
      { line: 'jinwoo', amount: jinwoo, daily: false },
      { line: 'iseo', amount: iseo, daily: false },
      { line: 'fixed', amount: fixed },
      { line: 'saving', amount: saving },
    ]
    const stored = async (month: string) =>
      (await db.select().from(allocations).where(eq(allocations.fromMonth, month)))[0].groups

    it('시작 전에는 없고, 시작하면 201로 다섯 줄(모두 0원, 공용만 하루 금액 보기), 두 번 시작은 409', async () => {
      expect(await allocationOf('2026-11')).toEqual({ allocation: null, started: false })
      const res = await http().post('/api/allocations/start').send({}).expect(201)
      const started: Allocation = res.body
      expect(started).toEqual({ from: '2026-11', lines: lines(0) })
      const invest = (await http().get('/api/categories').expect(200)).body.find(
        (c: Category) => c.name === '투자',
      )
      expect(invest).toMatchObject({ type: 'expense', excludeFromTotal: true })

      await fails(http().post('/api/allocations/start').send({}), 409, '이미 예산을 시작했어요.')
      expect(await allocationOf('2026-11')).toEqual({ allocation: started, started: true })
      expect(await allocationOf('2026-10')).toEqual({ allocation: null, started: true })
    })

    it('저장하면 200, DB에 다섯 줄 모양으로 남고 다시 읽어도 같다. 다음 달 저장은 지난달을 남긴다', async () => {
      await http().post('/api/allocations/start').send({}).expect(201)
      const november = lines(500_000, 700_000, 500_000, 810_000, 1_500_000)
      const saved: Allocation = (await http().put('/api/allocations/2026-11').send({ lines: november }).expect(200))
        .body
      expect(saved).toEqual({ from: '2026-11', lines: november })
      // DB jsonb 칸(groups)에 다섯 줄 그대로. 고정·저축·투자 줄에는 하루 금액 보기 칸이 없다
      expect(await stored('2026-11')).toEqual(november)
      expect((await stored('2026-11'))[3]).toEqual({ line: 'fixed', amount: 810_000 })
      expect((await stored('2026-11'))[4]).not.toHaveProperty('daily')
      expect(await allocationOf('2026-11')).toEqual({ allocation: saved, started: true })
      expect(await allocationOf('2027-03')).toEqual({ allocation: saved, started: true })

      today = '2026-12-03'
      const december = lines(1_310_000, 700_000, 500_000, 0, 1_500_000).map((l) =>
        l.line === 'jinwoo' ? { ...l, daily: true } : l,
      )
      const dec: Allocation = (await http().put('/api/allocations/2026-12').send({ lines: december }).expect(200)).body
      expect(dec).toEqual({ from: '2026-12', lines: december })
      expect(await allocationOf('2026-11')).toEqual({ allocation: saved, started: true })
      expect(await allocationOf('2026-12')).toEqual({ allocation: dec, started: true })
    })

    it('앞으로의 달에 저장하면 그 달부터 적용되고, 따로 정해 둔 뒤 달은 앞 달을 저장해도 그대로다. 지난달은 400', async () => {
      const started: Allocation = (await http().post('/api/allocations/start').send({}).expect(201)).body
      const january = lines(700_000, 300_000)
      const jan: Allocation = (await http().put('/api/allocations/2027-01').send({ lines: january }).expect(200)).body
      expect(jan).toEqual({ from: '2027-01', lines: january })
      expect(await allocationOf('2026-12')).toEqual({ allocation: started, started: true })
      expect(await allocationOf('2027-02')).toEqual({ allocation: jan, started: true })

      const nov: Allocation = (await http().put('/api/allocations/2026-11').send({ lines: lines(1_000_000) }).expect(200))
        .body
      expect(await allocationOf('2026-12')).toEqual({ allocation: nov, started: true })
      expect(await allocationOf('2027-01')).toEqual({ allocation: jan, started: true })
      expect((await db.select().from(allocations)).map((a) => a.fromMonth).sort()).toEqual(['2026-11', '2027-01'])

      await fails(http().put('/api/allocations/2026-10').send({ lines: lines(1) }), 400, '지난달 예산은 바꿀 수 없어요.')
      expect(await allocationOf('2026-10')).toEqual({ allocation: null, started: true })
    })

    it('예전 모양(분류를 묶던 항목)으로 DB에 남은 분배는 다섯 줄(고정 0원)로 바꿔 읽고, 다시 저장하면 다섯 줄 모양으로 저장된다', async () => {
      // 8080 장부의 12월 분배와 같은 모양을 DB에 바로 넣는다
      today = '2026-12-12'
      const invest = (await http().post('/api/categories').send({ type: 'expense', name: '투자', excludeFromTotal: true }).expect(201))
        .body.id
      const living = await Promise.all(['식비', '외식', '생활'].map((n) => categoryId(n)))
      const fixed = await Promise.all(['주거·관리비', '통신'].map((n) => categoryId(n)))
      const legacy = [
        { id: randomUUID(), name: '생활비', amount: 500_000, categoryIds: living, daily: true },
        { id: randomUUID(), name: '고정비', amount: 810_000, categoryIds: fixed, daily: false },
        { id: randomUUID(), name: '저축', amount: 1_500_000, categoryIds: [await categoryId('저축')], daily: false },
        { id: randomUUID(), name: '투자', amount: 0, categoryIds: [invest], daily: false },
        { id: randomUUID(), name: '진우 용돈', amount: 700_000, categoryIds: [], daily: false, owner: 'jinwoo' },
        { id: randomUUID(), name: '이서 용돈', amount: 500_000, categoryIds: [], daily: false, owner: 'iseo' },
      ]
      await db.execute(
        sql`insert into allocations (from_month, groups) values ('2026-12', ${JSON.stringify(legacy)}::jsonb)`,
      )
      const converted: Allocation = {
        from: '2026-12',
        lines: [
          { line: 'shared', amount: 1_310_000, daily: true },
          { line: 'jinwoo', amount: 700_000, daily: false },
          { line: 'iseo', amount: 500_000, daily: false },
          { line: 'fixed', amount: 0 },
          { line: 'saving', amount: 1_500_000 },
        ],
      }
      expect(await allocationOf('2026-12')).toEqual({ allocation: converted, started: true })
      // 읽기만 하면 DB 줄은 그대로, 다시 저장하면(바꾼 것이 없어도) 다섯 줄 모양으로 저장된다
      expect(await stored('2026-12')).toEqual(legacy)
      const saved: Allocation = (await http().put('/api/allocations/2026-12').send({ lines: converted.lines }).expect(200))
        .body
      expect(saved).toEqual(converted)
      expect(await stored('2026-12')).toEqual(converted.lines)
      expect(await allocationOf('2026-12')).toEqual({ allocation: converted, started: true })
    })

    it('고정 줄 전의 네 줄로 DB에 남은 분배는 고정 줄을 0원으로 채워 읽고, 다시 저장하면 다섯 줄로 저장된다', async () => {
      today = '2026-12-12'
      const fourLines = [
        { line: 'shared', amount: 1_310_000, daily: true },
        { line: 'jinwoo', amount: 700_000, daily: false },
        { line: 'iseo', amount: 500_000, daily: false },
        { line: 'saving', amount: 1_500_000 },
      ]
      await db.execute(
        sql`insert into allocations (from_month, groups) values ('2026-12', ${JSON.stringify(fourLines)}::jsonb)`,
      )
      const read = lines(1_310_000, 700_000, 500_000, 0, 1_500_000)
      expect(await allocationOf('2026-12')).toEqual({ allocation: { from: '2026-12', lines: read }, started: true })
      expect(await stored('2026-12')).toEqual(fourLines)
      // 8080 계획처럼 공용 131만을 공용 50만·고정 81만으로 나눠 저장한다
      const split = lines(500_000, 700_000, 500_000, 810_000, 1_500_000)
      expect((await http().put('/api/allocations/2026-12').send({ lines: split }).expect(200)).body).toEqual({
        from: '2026-12',
        lines: split,
      })
      expect(await stored('2026-12')).toEqual(split)
    })

    it('잘못된 분배는 400과 장부 코어와 같은 문구, 잘못된 달은 400', async () => {
      await http().post('/api/allocations/start').send({}).expect(201)
      const [shared, jinwoo, iseo, fixed, saving] = lines(0)
      const cases: [object[], string][] = [
        [[shared, jinwoo, iseo, fixed], '예산 줄을 확인하세요.'],
        // 고정 줄이 없는 네 줄(예전 모양)은 받지 않는다
        [[shared, jinwoo, iseo, saving], '예산 줄을 확인하세요.'],
        [[shared, shared, iseo, fixed, saving], '예산 줄을 확인하세요.'],
        [[shared, jinwoo, iseo, fixed, { line: 'invest', amount: 0 }], '예산 줄을 확인하세요.'],
        [[{ ...shared, amount: 1.5 }, jinwoo, iseo, fixed, saving], '예산 금액을 확인하세요.'],
        [[{ ...shared, amount: -1 }, jinwoo, iseo, fixed, saving], '예산 금액을 확인하세요.'],
        [[shared, jinwoo, iseo, { ...fixed, amount: -1 }, saving], '예산 금액을 확인하세요.'],
        [[{ ...shared, daily: 'yes' }, jinwoo, iseo, fixed, saving], '하루 금액 보기 여부를 확인하세요.'],
        [[shared, jinwoo, iseo, { ...fixed, daily: true }, saving], '하루 금액 보기 여부를 확인하세요.'],
        [[shared, jinwoo, iseo, fixed, { ...saving, daily: true }], '하루 금액 보기 여부를 확인하세요.'],
      ]
      for (const [next, message] of cases) {
        await fails(http().put('/api/allocations/2026-11').send({ lines: next }), 400, message)
      }
      await http().put('/api/allocations/2026-11').send(lines(0)).expect(400)
      await http().put('/api/allocations/2026-11').send({}).expect(400)
      // 예전 모양(항목·분류)은 받지 않는다
      await http()
        .put('/api/allocations/2026-11')
        .send({ groups: [{ id: null, name: '생활비', amount: 0, categoryIds: [] }] })
        .expect(400)
      expect(await allocationOf('2026-11')).toEqual({ allocation: { from: '2026-11', lines: lines(0) }, started: true })
      for (const month of ['2026-13', 'abc', '2026-1']) {
        await fails(http().get(`/api/allocations/${month}`), 400, '날짜를 확인하세요.')
        await fails(http().put(`/api/allocations/${month}`).send({ lines: lines(0) }), 400, '날짜를 확인하세요.')
      }
      // 달 없이 저장하던 주소는 없다
      await http().put('/api/allocations').send({ lines: lines(0) }).expect(404)
    })
  })

  describe('통계: 최근 6개월', () => {
    const months = async (end: string): Promise<MonthTotals[]> =>
      (await http().get('/api/stats/months').query({ end }).expect(200)).body

    it('보는 달과 그 앞 5개월의 수입·지출을 DB에서 읽어 오래된 달부터 준다. 해를 넘겨도 이어진다', async () => {
      today = '2027-01-15'
      const food = await categoryId('식비')
      const saving = await categoryId('저축')
      const phone = await categoryId('통신')
      const pay = await categoryId('급여', 'income')
      const record = (type: 'income' | 'expense', date: string, amount: number, category: string) =>
        addTransaction({ type, amount, date, categoryId: category, paymentMethod: null, memo: null })
      const spend = (date: string, amount: number, category = food) =>
        record('expense', date, amount, category)
      const bill = (date: string, amount: number): TransactionInput => ({
        type: 'expense',
        amount,
        date,
        categoryId: phone,
        paymentMethod: null,
        memo: '통신비',
      })
      await spend('2026-07-31', 9_999) // 창 밖(앞)
      await spend('2026-08-05', 10_000)
      await record('income', '2026-08-10', 2_000_000, pay)
      await spend('2026-10-01', 300_000, saving) // 합계 제외
      await spend('2026-12-31', 50_000)
      const trashed = await spend('2026-12-30', 7_000)
      await http().delete(`/api/transactions/${trashed.id}`).expect(204)
      await spend('2027-02-01', 9_999) // 창 밖(뒤)
      // 매월 20일 통신비: 11·12월은 기록, 1월 20일은 오늘 뒤라 예정. 미리 저장해 둬도 예정이라 세지 않는다
      const rule: RecurringRule = (
        await http()
          .post('/api/recurring-rules')
          .send({ frequency: 'monthly', endMonth: null, transaction: bill('2026-11-20', 55_000) })
          .expect(201)
      ).body
      await http()
        .put(`/api/recurring-rules/${rule.id}/occurrences/2027-01-20`)
        .send(bill('2027-01-20', 60_000))
        .expect(200)
      // API를 거치지 않고 DB에 바로 넣은 내역도 센다
      const stamp = new Date(Date.UTC(2027, 0, 10))
      await db.insert(transactions).values({
        id: randomUUID(),
        type: 'expense',
        amount: 20_000,
        date: '2027-01-10',
        categoryId: food,
        createdAt: stamp,
        updatedAt: stamp,
      })

      expect(await months('2027-01')).toEqual([
        { month: '2026-08', income: 2_000_000, expense: 10_000, excludedExpense: 0 },
        { month: '2026-09', income: 0, expense: 0, excludedExpense: 0 },
        { month: '2026-10', income: 0, expense: 0, excludedExpense: 300_000 },
        { month: '2026-11', income: 0, expense: 55_000, excludedExpense: 0 },
        { month: '2026-12', income: 0, expense: 50_000 + 55_000, excludedExpense: 0 },
        { month: '2027-01', income: 0, expense: 20_000, excludedExpense: 0 },
      ])
      // 앞으로의 달은 날짜가 오기 전이라 직접 적은 내역(2월 1일)도 예정으로 빠진다
      expect((await months('2027-02')).at(-1)).toEqual({
        month: '2027-02',
        income: 0,
        expense: 0,
        excludedExpense: 0,
      })
    })

    it('빈 장부는 6개월 모두 0', async () => {
      expect((await months('2026-11')).map((m) => [m.month, m.income + m.expense + m.excludedExpense])).toEqual([
        ['2026-06', 0],
        ['2026-07', 0],
        ['2026-08', 0],
        ['2026-09', 0],
        ['2026-10', 0],
        ['2026-11', 0],
      ])
    })

    it('끝 달이 없거나 틀리거나 여러 개면 400 날짜를 확인하세요', async () => {
      for (const end of ['2026-13', '2026-00', '2026-1', '26-11', 'abc', '2026-11-01', '']) {
        await fails(http().get('/api/stats/months').query({ end }), 400, '날짜를 확인하세요.')
      }
      await fails(http().get('/api/stats/months'), 400, '날짜를 확인하세요.')
      await fails(http().get('/api/stats/months?end=2026-11&end=2026-12'), 400, '날짜를 확인하세요.')
    })
  })

  describe('오류 응답', () => {
    const respond = (exception: unknown) => {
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
      new HttpExceptionFilter().catch(exception, host)
      return sent
    }

    it('DB 유니크 위반은 서버 오류(500)가 아니라 409 이미 있는 내용이에요', async () => {
      // 보통은 장부 코어가 먼저 막는다. 막지 못한 겹침이 서버 오류로 보이지 않게 하는 마지막 그물이다
      const duplicated = await db
        .insert(categories)
        .values([
          { type: 'expense', name: '간식', sortOrder: 100 },
          { type: 'expense', name: '간식', sortOrder: 101 },
        ])
        .then(
          () => null,
          (error: unknown) => error,
        )
      expect(duplicated).not.toBeNull()
      const conflict = { status: 409, body: { message: '이미 있는 내용이에요.' } }
      expect(respond(duplicated)).toEqual(conflict)
      expect(respond(Object.assign(new Error('pg'), { code: '23505' }))).toEqual(conflict)
    })
  })
})
