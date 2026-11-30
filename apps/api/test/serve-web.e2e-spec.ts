import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import type { INestApplication } from '@nestjs/common'
import request from 'supertest'
import { createTestApp } from './app.js'

const INDEX = '<!doctype html><title>가계부</title>'
const ASSET = 'console.log("app")'
const LONG_LIVED = 'public, max-age=31536000, immutable'

describe('화면 내기(WEB_DIST)', () => {
  let app: INestApplication
  let dir: string
  const http = () => request(app.getHttpServer())

  beforeAll(async () => {
    // 화면 빌드(apps/web/dist)와 같은 모양의 임시 폴더
    dir = mkdtempSync(join(tmpdir(), 'gagyeboo-web-'))
    mkdirSync(join(dir, 'assets'))
    writeFileSync(join(dir, 'index.html'), INDEX)
    writeFileSync(join(dir, 'assets', 'index-C0ffee12.js'), ASSET)
    writeFileSync(join(dir, 'sw.js'), 'self.skipWaiting()')
    writeFileSync(join(dir, 'favicon.svg'), '<svg xmlns="http://www.w3.org/2000/svg"/>')
    ;({ app } = await createTestApp({ webDist: dir }))
  })

  afterAll(async () => {
    await app.close()
    rmSync(dir, { recursive: true, force: true })
  })

  it('/는 index.html을 주고 캐시하지 않는다', async () => {
    const res = await http().get('/').expect(200)
    expect(res.text).toBe(INDEX)
    expect(res.headers['content-type']).toMatch(/^text\/html/)
    expect(res.headers['cache-control']).toBe('no-cache')
  })

  it('파일이 없는 화면 주소(/calendar 등)도 index.html', async () => {
    for (const path of ['/calendar', '/settings/categories', '/index.html']) {
      const res = await http().get(path).expect(200)
      expect(res.text).toBe(INDEX)
      expect(res.headers['cache-control']).toBe('no-cache')
    }
  })

  it('해시가 붙은 파일은 오래 캐시하고, 서비스 워커는 캐시하지 않는다', async () => {
    const asset = await http().get('/assets/index-C0ffee12.js').expect(200)
    expect(asset.text).toBe(ASSET)
    expect(asset.headers['cache-control']).toBe(LONG_LIVED)
    const sw = await http().get('/sw.js').expect(200)
    expect(sw.headers['cache-control']).toBe('no-cache')
    const icon = await http().get('/favicon.svg').expect(200)
    expect(icon.headers['cache-control']).not.toBe(LONG_LIVED)
  })

  it('없는 파일(확장자가 있는 경로)은 화면으로 바꾸지 않고 404', async () => {
    const res = await http().get('/assets/missing.js').expect(404)
    expect(res.text).not.toBe(INDEX)
  })

  it('/api는 그대로: 상태는 JSON, 없는 주소는 JSON 404', async () => {
    const health = await http().get('/api/health').expect(200)
    expect(health.body).toEqual({ status: 'ok', db: 'ok' })
    for (const path of ['/api/nope', '/api']) {
      const res = await http().get(path).expect(404)
      expect(res.headers['content-type']).toMatch(/^application\/json/)
      expect(res.body).toEqual({ message: '없는 주소예요.' })
    }
  })

  it('JSON이 아닌 POST는 화면 주소든 API든 415', async () => {
    await http().post('/calendar').set('content-type', 'text/plain').send('x').expect(415)
    await http().post('/api/transactions').set('content-type', 'text/plain').send('x').expect(415)
  })
})

describe('WEB_DIST가 없으면', () => {
  let app: INestApplication

  beforeAll(async () => {
    ;({ app } = await createTestApp())
  })

  afterAll(async () => {
    await app.close()
  })

  it('화면을 내지 않는다(개발 때는 Vite가 화면을 낸다)', async () => {
    await request(app.getHttpServer()).get('/').expect(404)
    await request(app.getHttpServer()).get('/calendar').expect(404)
  })
})
