import http from 'node:http'
import type { AddressInfo } from 'node:net'
import type { INestApplication } from '@nestjs/common'
import type { Category, TransactionInput } from '@gagyeboo/shared/ledger'
import request from 'supertest'
import type { Database } from '../src/db/db.module.js'
import type { Clock } from '../src/ledger/clock.js'
import { RecurringScheduler } from '../src/ledger/recurring.scheduler.js'
import { createTestApp, resetDb } from './app.js'

/** 변경 알림이 오지 않아야 할 때 기다리는 시간(ms) */
const QUIET_MS = 200
/** 알림이 와야 할 때 기다리는 한도(ms) */
const WAIT_MS = 3_000

/** SSE에 붙은 연결 하나. 받은 글을 모아 둔다 */
class SseClient {
  text = ''
  status = 0
  contentType = ''
  private req!: http.ClientRequest
  private res?: http.IncomingMessage

  static connect(port: number): Promise<SseClient> {
    const client = new SseClient()
    return new Promise((resolve, reject) => {
      client.req = http.get({ port, host: '127.0.0.1', path: '/api/events' }, (res) => {
        client.res = res
        client.status = res.statusCode ?? 0
        client.contentType = String(res.headers['content-type'])
        res.setEncoding('utf8')
        res.on('data', (chunk: string) => (client.text += chunk))
        void client.until(() => client.text.includes(': connected')).then(() => resolve(client), reject)
      })
      client.req.on('error', reject)
    })
  }

  get changedCount() {
    return this.text.split('data: {"type":"changed"}\n\n').length - 1
  }

  /** 조건이 될 때까지 기다린다. 한도를 넘으면 실패 */
  async until(cond: () => boolean, timeout = WAIT_MS) {
    const start = Date.now()
    while (!cond()) {
      if (Date.now() - start > timeout) throw new Error(`시간 초과. 받은 글: ${JSON.stringify(this.text)}`)
      await new Promise((r) => setTimeout(r, 10))
    }
  }

  /** 변경 알림이 `count`개가 될 때까지 기다린다 */
  waitChanged(count: number) {
    return this.until(() => this.changedCount >= count)
  }

  /** 잠시 기다려도 알림이 늘지 않았는지 */
  async expectQuiet() {
    const before = this.changedCount
    await new Promise((r) => setTimeout(r, QUIET_MS))
    expect(this.changedCount).toBe(before)
  }

  onEnd(fn: () => void) {
    this.res?.on('close', fn)
  }

  close() {
    this.req.destroy()
  }
}

describe('변경 알림(SSE)와 반복 채우기', () => {
  let app: INestApplication
  let db: Database
  let port: number
  let sse: SseClient
  let today = '2026-11-29'
  const clock: Clock = { today: () => today, now: () => new Date() }
  const api = () => request(app.getHttpServer())

  beforeAll(async () => {
    ;({ app, db } = await createTestApp({ clock }))
    await app.listen(0, '127.0.0.1')
    port = (app.getHttpServer().address() as AddressInfo).port
  })

  beforeEach(async () => {
    await resetDb(db)
    today = '2026-11-29'
    sse = await SseClient.connect(port)
  })

  afterEach(() => sse.close())

  afterAll(async () => {
    await app.close()
  })

  const expenseId = async () => {
    const list: Category[] = (await api().get('/api/categories').expect(200)).body
    return list.find((c) => c.name === '외식')!.id
  }

  const lunch = (categoryId: string): TransactionInput => ({
    type: 'expense',
    amount: 12_000,
    date: '2026-11-28',
    categoryId,
    paymentMethod: null,
    memo: null,
  })

  /** 9월 25일부터 매달 반복하는 항목을 만든다(오늘이 11-29라 9·10·11월 회차가 채워진다) */
  const createMonthlyRule = async () => {
    await api()
      .post('/api/recurring-rules')
      .send({ frequency: 'monthly', endMonth: null, transaction: { ...lunch(await expenseId()), date: '2026-09-25' } })
      .expect(201)
    await sse.waitChanged(1)
  }

  it('연결하면 text/event-stream으로 `: connected`를 먼저 준다', () => {
    expect(sse.status).toBe(200)
    expect(sse.contentType).toContain('text/event-stream')
    expect(sse.text).toBe(': connected\n\n')
  })

  it('내역을 추가하면 changed를 받는다', async () => {
    await api().post('/api/transactions').send(lunch(await expenseId())).expect(201)
    await sse.waitChanged(1)
    expect(sse.text).toContain('data: {"type":"changed"}\n\n')
  })

  it('수정과 삭제도 알린다', async () => {
    const id = (await api().post('/api/transactions').send(lunch(await expenseId())).expect(201)).body.id
    await sse.waitChanged(1)
    await api().patch(`/api/transactions/${id}`).send({ ...lunch(await expenseId()), amount: 1 }).expect(200)
    await sse.waitChanged(2)
    await api().delete(`/api/transactions/${id}`).expect(204)
    await sse.waitChanged(3)
  })

  it('여러 건 지우기와 되살리기는 한 번씩 알리고, 휴지통 보기는 알리지 않는다', async () => {
    const add = async () => (await api().post('/api/transactions').send(lunch(await expenseId())).expect(201)).body.id
    const ids = [await add(), await add()]
    await sse.waitChanged(2)
    await api().post('/api/transactions/delete').send({ ids }).expect(204)
    await sse.waitChanged(3)
    await api().get('/api/transactions/trash').expect(200)
    await api().post('/api/transactions/restore').send({ ids }).expect(204)
    await sse.waitChanged(4)
    await sse.expectQuiet()
    expect(sse.changedCount).toBe(4)
  })

  it('붙여넣기 맞춰 보기는 읽기만 해서 알리지 않고, 한 번에 저장은 여러 건이어도 한 번만 알린다', async () => {
    const draft = { type: 'expense', amount: 12_000, date: '2026-11-28', merchant: '스타벅스', cancel: false }
    await api().post('/api/transactions/lookup').send({ items: [draft, { ...draft, cancel: true }] }).expect(200)
    await sse.expectQuiet()
    expect(sse.changedCount).toBe(0)
    const categoryId = await expenseId()
    await api()
      .post('/api/transactions/apply')
      .send({ create: [lunch(categoryId), { ...lunch(categoryId), amount: 3_000 }, lunch(categoryId)] })
      .expect(201)
    await sse.waitChanged(1)
    await sse.expectQuiet()
    expect(sse.changedCount).toBe(1)
  })

  it('반복 회차 하나 건너뛰기도 알린다', async () => {
    await createMonthlyRule()
    const rule = (await api().get('/api/recurring-rules').expect(200)).body[0]
    await api().post(`/api/recurring-rules/${rule.id}/occurrences/2026-12-25/skip`).send({}).expect(200)
    await sse.waitChanged(2)
  })

  it('실패한 요청(400)과 읽기만 하는 요청은 알리지 않는다', async () => {
    await api().post('/api/transactions').send({ ...lunch(await expenseId()), amount: -1 }).expect(400)
    await api().get('/api/categories').expect(200)
    await sse.expectQuiet()
    expect(sse.changedCount).toBe(0)
    // 알림 통로는 멀쩡하다
    await api().post('/api/transactions').send(lunch(await expenseId())).expect(201)
    await sse.waitChanged(1)
    expect(sse.changedCount).toBe(1)
  })

  it('연결된 모든 기기에 알린다', async () => {
    const other = await SseClient.connect(port)
    try {
      await api().post('/api/transactions').send(lunch(await expenseId())).expect(201)
      await Promise.all([sse.waitChanged(1), other.waitChanged(1)])
    } finally {
      other.close()
    }
  })

  describe('반복 채우기 스케줄러', () => {
    it('날짜가 된 새 회차를 만들면 changed를 받는다', async () => {
      await createMonthlyRule()
      today = '2026-12-26' // 12-25 회차가 날짜가 됐다
      const created = await app.get(RecurringScheduler).fill()
      expect(created).toBe(1)
      await sse.waitChanged(2)
    })

    it('만들 회차가 없으면 알리지 않는다', async () => {
      await createMonthlyRule()
      expect(await app.get(RecurringScheduler).fill()).toBe(0)
      await sse.expectQuiet()
      expect(sse.changedCount).toBe(1) // 반복 항목을 만들 때의 것뿐
    })

    it('내역 조회가 새 회차를 채우면 changed를 받고, 다음 조회는 알리지 않는다', async () => {
      await createMonthlyRule()
      today = '2026-12-26'
      await api().get('/api/entries').query({ month: '2026-12' }).expect(200)
      await sse.waitChanged(2)
      await api().get('/api/entries').query({ month: '2026-12' }).expect(200)
      await sse.expectQuiet()
      expect(sse.changedCount).toBe(2)
    })
  })

})

describe('SSE 종료', () => {
  it('앱을 닫으면 열려 있는 연결이 끝나고 닫기가 멈추지 않는다', async () => {
    const { app } = await createTestApp()
    await app.listen(0, '127.0.0.1')
    const port = (app.getHttpServer().address() as AddressInfo).port
    const client = await SseClient.connect(port)
    const ended = new Promise<void>((resolve) => client.onEnd(resolve))
    await app.close()
    await ended
  })
})
