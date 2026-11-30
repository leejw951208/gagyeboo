import type { INestApplication } from '@nestjs/common'
import request from 'supertest'
import { createTestApp } from './app.js'

describe('서버 상태', () => {
  let app: INestApplication

  beforeAll(async () => {
    ;({ app } = await createTestApp())
  })

  afterAll(async () => {
    await app.close()
  })

  it('GET /api/health는 서버와 DB가 살아 있음을 알려 준다', async () => {
    const res = await request(app.getHttpServer()).get('/api/health').expect(200)
    expect(res.body).toEqual({ status: 'ok', db: 'ok' })
  })

  it('없는 주소는 404와 message', async () => {
    const res = await request(app.getHttpServer()).get('/api/nope').expect(404)
    expect(typeof res.body.message).toBe('string')
  })

  it('/api 밖의 주소는 쓰지 않는다', async () => {
    await request(app.getHttpServer()).get('/health').expect(404)
  })
})
