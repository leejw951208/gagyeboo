import type { INestApplication } from '@nestjs/common'
import type { Person } from '@gagyeboo/shared/ledger'
import { sql } from 'drizzle-orm'
import request from 'supertest'
import type { Database } from '../src/db/db.module.js'
import type { Clock } from '../src/ledger/clock.js'
import { createTestApp, resetDb } from './app.js'

describe('사람 API', () => {
  let app: INestApplication
  let db: Database
  const clock: Clock = { today: () => '2026-12-15', now: () => new Date('2026-12-15T03:00:00.000Z') }
  const http = () => request(app.getHttpServer())
  const list = async () => (await http().get('/api/people').expect(200)).body as Person[]

  beforeAll(async () => {
    ;({ app, db } = await createTestApp({ clock }))
  })
  beforeEach(() => resetDb(db))
  afterAll(() => app.close())

  it('새 장부는 나 한 명으로 시작하고, 다시 읽어도 한 벌이다', async () => {
    await resetDb(db, [])
    await list()
    expect(await list()).toEqual([{ id: 'me', name: '나', sortOrder: 0, hiddenMonth: null }])
  })

  it('추가하고, 이름을 바꾸고, 빼고, 다시 추가한다', async () => {
    const added = (await http().post('/api/people').send({ name: '하루' }).expect(201)).body as Person
    await http().patch(`/api/people/${added.id}`).send({ name: '하나' }).expect(200)
    await http().patch('/api/people/iseo').send({ hidden: true }).expect(200)
    expect((await list()).map((p) => [p.name, p.hiddenMonth])).toEqual([
      ['진우', null],
      ['이서', '2026-12'],
      ['하나', null],
    ])
    await http().patch('/api/people/iseo').send({ hidden: false }).expect(200)
    expect((await list())[1].hiddenMonth).toBeNull()
  })

  it('완전히 지우면 기록을 옮기고, 휴지통을 비우면 내역이 DB에서 없어진다. 비운 자동 기록 회차는 다시 생기지 않는다', async () => {
    const categoryId = ((await http().get('/api/categories').expect(200)).body as { id: string }[])[0].id
    const lunch = { type: 'expense', amount: 9000, date: '2026-12-01', categoryId, paymentMethod: null, memo: null }
    await http().post('/api/transactions').send({ ...lunch, owner: 'iseo' }).expect(201)
    expect((await http().get('/api/people/iseo/references').expect(200)).body).toEqual({ transactions: 1, trashed: 0, rules: 0 })
    await http().delete('/api/people/iseo').expect(400, { message: '누구 몫으로 옮길지 고르세요.' })
    await http().delete('/api/people/iseo?moveTo=jinwoo').expect(204)
    expect((await list()).map((p) => p.id)).toEqual(['jinwoo'])

    const entries = async () =>
      (await http().get('/api/entries?month=2026-12').expect(200)).body as { id: string; owner: string; occurrenceDate: string | null }[]
    await http()
      .post('/api/recurring-rules')
      .send({ frequency: 'monthly', endMonth: null, transaction: { ...lunch, date: '2026-12-10' } })
      .expect(201)
    const all = await entries()
    expect(all.map((e) => e.owner).sort()).toEqual(['jinwoo', 'shared'])
    await http().post('/api/transactions/delete').send({ ids: all.map((e) => e.id) }).expect(204)
    await http().delete('/api/transactions/trash').expect(204)
    expect((await http().get('/api/transactions/trash').expect(200)).body).toEqual([])
    expect(await entries()).toEqual([])
    expect((await db.execute(sql`select count(*)::int as n from transactions`)).rows).toEqual([{ n: 0 }])
  })

  it('틀린 요청은 문구와 함께 막는다', async () => {
    const fails = async (req: request.Test, status: number, message: string) =>
      expect((await req.expect(status)).body).toEqual({ message })
    await fails(http().post('/api/people').send({}), 400, '이름을 입력하세요.')
    await fails(http().post('/api/people').send({ name: '진우' }), 409, '이미 있는 이름이에요.')
    await fails(http().patch('/api/people/jinwoo').send({}), 400, '바꿀 내용을 보내세요.')
    await fails(http().patch('/api/people/mom').send({ name: '엄마' }), 404, '없는 사람입니다.')
  })
})
