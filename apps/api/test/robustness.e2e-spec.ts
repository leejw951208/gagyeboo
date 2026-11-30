import type { INestApplication } from '@nestjs/common'
import { categories } from '@gagyeboo/shared'
import { Client } from 'pg'
import request from 'supertest'
import type { Database } from '../src/db/db.module.js'
import { createTestApp, resetDb } from './app.js'
import { TEST_DATABASE_URL } from './env.js'

describe('서버 튼튼함', () => {
  let app: INestApplication
  let db: Database
  const http = () => request(app.getHttpServer())

  beforeAll(async () => {
    ;({ app, db } = await createTestApp())
  })

  beforeEach(async () => {
    await resetDb(db)
  })

  afterAll(async () => {
    await app.close()
  })

  it('DB가 쉬고 있던 연결을 끊어도 서버는 살아 있고 다시 연결한다', async () => {
    await http().get('/api/health').expect(200)
    const admin = new Client({ connectionString: TEST_DATABASE_URL })
    await admin.connect()
    try {
      await admin.query(
        `select pg_terminate_backend(pid) from pg_stat_activity
         where datname = current_database() and pid <> pg_backend_pid()`,
      )
    } finally {
      await admin.end()
    }
    await new Promise((resolve) => setTimeout(resolve, 200))
    await http().get('/api/health').expect(200)
  })

  it('폼 형식(urlencoded) 요청은 받지 않는다(다른 사이트의 숨은 폼이 장부를 못 바꾸게)', async () => {
    await http().get('/api/categories').expect(200)
    const before = await db.$count(categories)
    await http()
      .post('/api/categories')
      .set('content-type', 'application/x-www-form-urlencoded')
      .send('type=expense&name=hacked')
      .expect(415)
    expect(await db.$count(categories)).toBe(before)
  })

  it('JSON이 아닌 POST는 본문이 없어도 받지 않는다(다른 사이트가 사전 확인 없이 보내는 단순 요청 차단)', async () => {
    const refused = { message: '요청 형식을 확인하세요.' }
    const none = await http().post('/api/allocations/start').expect(415)
    expect(none.body).toEqual(refused)
    const text = await http().post('/api/allocations/start').set('content-type', 'text/plain').send('x').expect(415)
    expect(text.body).toEqual(refused)
    // 앞의 두 요청으로 분배가 시작되지 않았으니, JSON으로 보내면 처음 시작이라 201(이미 시작했다면 409)
    await http().post('/api/allocations/start').set('content-type', 'application/json; charset=utf-8').send({}).expect(201)
  })

  it('깨진 JSON과 없는 주소도 한국어 문구', async () => {
    const bad = await http()
      .post('/api/categories')
      .set('content-type', 'application/json')
      .send('{"type":')
      .expect(400)
    expect(bad.body).toEqual({ message: '요청 형식을 확인하세요.' })
    const missing = await http().delete('/api/nowhere/x').expect(404)
    expect(missing.body).toEqual({ message: '없는 주소예요.' })
  })
})
