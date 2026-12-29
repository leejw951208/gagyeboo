import type { INestApplication } from '@nestjs/common'
import { categories, type Category } from '@gagyeboo/shared'
import { eq } from 'drizzle-orm'
import request from 'supertest'
import type { Database } from '../src/db/db.module.js'
import { createTestApp, resetDb } from './app.js'

describe('분류 API', () => {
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

  const list = async (): Promise<Category[]> => (await http().get('/api/categories').expect(200)).body

  describe('목록', () => {
    it('처음 열면 기본 분류 17개를 채운다(지출 먼저, 순서대로)', async () => {
      const body = await list()
      expect(body).toHaveLength(17)
      expect(body[0]).toMatchObject({
        type: 'expense',
        name: '식비',
        sortOrder: 0,
        excludeFromTotal: false,
      })
      expect(body[0].id).toEqual(expect.any(String))
      expect(body.filter((c) => c.excludeFromTotal).map((c) => c.name)).toEqual(['저축'])
      expect(body.slice(13).map((c) => c.name)).toEqual(['급여', '부수입', '용돈', '기타'])
      expect(Object.keys(body[0]).sort()).toEqual([
        'color',
        'excludeFromTotal',
        'icon',
        'id',
        'monthlyLimit',
        'name',
        'sortOrder',
        'type',
      ])
      // 기본 분류의 아이콘·색은 비어 있다(화면이 이름표로 기본 모양을 그린다)
      expect(body.every((c) => c.icon === null && c.color === null)).toBe(true)
      // 한도도 없다
      expect(body.every((c) => c.monthlyLimit === null)).toBe(true)
    })

    it('두 기기가 동시에 처음 열어도 기본 분류는 한 벌만', async () => {
      const [a, b] = await Promise.all([http().get('/api/categories'), http().get('/api/categories')])
      expect(a.body).toHaveLength(17)
      expect(b.body).toHaveLength(17)
      expect(await db.$count(categories)).toBe(17)
    })
  })

  describe('추가', () => {
    it('이름을 다듬어 같은 유형 맨 뒤에 붙인다', async () => {
      await list()
      const res = await http().post('/api/categories').send({ type: 'expense', name: '  커피 ' }).expect(201)
      expect(res.body).toMatchObject({
        type: 'expense',
        name: '커피',
        sortOrder: 13,
        excludeFromTotal: false,
        icon: null,
        color: null,
        monthlyLimit: null,
      })
      expect((await list()).find((c) => c.name === '커피')?.id).toBe(res.body.id)
    })

    it('같은 유형에서 앞뒤 공백·대소문자만 다른 이름은 막고, 다른 유형에는 쓸 수 있다', async () => {
      await list()
      await http().post('/api/categories').send({ type: 'expense', name: 'Coffee' }).expect(201)
      for (const name of [' Coffee', 'coffee', 'COFFEE ']) {
        const res = await http().post('/api/categories').send({ type: 'expense', name }).expect(409)
        expect(res.body).toEqual({ message: '이미 있는 카테고리예요.' })
      }
      await http().post('/api/categories').send({ type: 'income', name: 'coffee' }).expect(201)
      await http().post('/api/categories').send({ type: 'expense', name: '외식' }).expect(409)
    })

    it('같은 이름을 동시에 넣으면 하나만 들어간다', async () => {
      await list()
      const results = await Promise.all([
        http().post('/api/categories').send({ type: 'expense', name: '간식' }),
        http().post('/api/categories').send({ type: 'expense', name: '간식' }),
      ])
      expect(results.map((r) => r.status).sort()).toEqual([201, 409])
    })

    it('수입 분류는 합계 제외를 켤 수 없다', async () => {
      await list()
      const res = await http()
        .post('/api/categories')
        .send({ type: 'income', name: '상여', excludeFromTotal: true })
        .expect(201)
      expect(res.body.excludeFromTotal).toBe(false)
    })

    it('지출 분류는 합계 제외를 켜서 만들 수 있다', async () => {
      await list()
      const res = await http()
        .post('/api/categories')
        .send({ type: 'expense', name: '카드대금', excludeFromTotal: true })
        .expect(201)
      expect(res.body.excludeFromTotal).toBe(true)
    })

    it('잘못된 입력은 400과 화면과 같은 문구', async () => {
      const cases: [object, string][] = [
        [{ type: 'expense', name: '   ' }, '카테고리 이름을 입력하세요.'],
        [{ type: 'expense', name: '가'.repeat(21) }, '카테고리 이름은 20자까지 쓸 수 있어요.'],
        [{ type: 'transfer', name: '이체' }, '수입인지 지출인지 고르세요.'],
      ]
      for (const [body, message] of cases) {
        const res = await http().post('/api/categories').send(body).expect(400)
        expect(res.body).toEqual({ message })
      }
      await http().post('/api/categories').send({ type: 'expense', name: '커피', color: 'red' }).expect(400)
      await http().post('/api/categories').set('content-type', 'application/json').expect(400)
    })
  })

  describe('고치기', () => {
    it('이름을 바꾸고 합계 제외를 켠다', async () => {
      const dining = (await list()).find((c) => c.name === '외식')!
      const renamed = await http()
        .patch(`/api/categories/${dining.id}`)
        .send({ name: ' 외식·배달 ' })
        .expect(200)
      expect(renamed.body).toMatchObject({ id: dining.id, name: '외식·배달', sortOrder: dining.sortOrder })
      const excluded = await http()
        .patch(`/api/categories/${dining.id}`)
        .send({ excludeFromTotal: true })
        .expect(200)
      expect(excluded.body).toMatchObject({ name: '외식·배달', excludeFromTotal: true })
    })

    it('자기 이름 그대로는 괜찮고, 다른 분류 이름은 409', async () => {
      const all = await list()
      const dining = all.find((c) => c.name === '외식')!
      await http().patch(`/api/categories/${dining.id}`).send({ name: '외식' }).expect(200)
      const res = await http().patch(`/api/categories/${dining.id}`).send({ name: '식비' }).expect(409)
      expect(res.body).toEqual({ message: '이미 있는 카테고리예요.' })
    })

    it('수입 분류는 합계 제외가 늘 꺼져 있다', async () => {
      const salary = (await list()).find((c) => c.name === '급여')!
      const res = await http()
        .patch(`/api/categories/${salary.id}`)
        .send({ excludeFromTotal: true })
        .expect(200)
      expect(res.body.excludeFromTotal).toBe(false)
    })

    it('아이콘·색을 고르면 DB에 저장되고, null로 기본 모양으로 되돌린다', async () => {
      const dining = (await list()).find((c) => c.name === '외식')!
      const stored = async () =>
        (
          await db
            .select({ icon: categories.icon, color: categories.color, name: categories.name })
            .from(categories)
            .where(eq(categories.id, dining.id))
        )[0]

      const iconOnly = await http()
        .patch(`/api/categories/${dining.id}`)
        .send({ icon: '식' })
        .expect(200)
      expect(iconOnly.body).toMatchObject({ id: dining.id, name: '외식', icon: '식', color: null })
      expect(await stored()).toEqual({ icon: '식', color: null, name: '외식' })

      await http().patch(`/api/categories/${dining.id}`).send({ color: 'teal' }).expect(200)
      expect(await stored()).toEqual({ icon: '식', color: 'teal', name: '외식' })
      expect((await list()).find((c) => c.id === dining.id)).toMatchObject({ icon: '식', color: 'teal' })

      // 이름을 바꿔도 모양은 그대로
      await http().patch(`/api/categories/${dining.id}`).send({ name: '배달' }).expect(200)
      expect(await stored()).toEqual({ icon: '식', color: 'teal', name: '배달' })

      const reset = await http()
        .patch(`/api/categories/${dining.id}`)
        .send({ icon: null, color: null })
        .expect(200)
      expect(reset.body).toMatchObject({ name: '배달', icon: null, color: null })
      expect(await stored()).toEqual({ icon: null, color: null, name: '배달' })
    })

    it('목록 밖의 아이콘·색은 400과 화면과 같은 문구, 아무것도 바꾸지 않는다', async () => {
      const dining = (await list()).find((c) => c.name === '외식')!
      const cases: [object, string][] = [
        [{ icon: '밥' }, '표시 글자를 이름에서 고르세요.'],
        [{ icon: 1 }, '표시 글자를 이름에서 고르세요.'],
        [{ color: 'crimson' }, '색을 목록에서 고르세요.'],
        [{ color: '#ff0000' }, '색을 목록에서 고르세요.'],
        [{ name: '배달', color: 'Red' }, '색을 목록에서 고르세요.'],
      ]
      for (const [body, message] of cases) {
        const res = await http().patch(`/api/categories/${dining.id}`).send(body).expect(400)
        expect(res.body).toEqual({ message })
      }
      expect((await list()).find((c) => c.id === dining.id)).toMatchObject({
        name: '외식',
        icon: null,
        color: null,
      })
    })

    it('지출 분류에 월 한도를 두면 DB에 저장되고, null로 지운다', async () => {
      const dining = (await list()).find((c) => c.name === '외식')!
      const stored = async () =>
        (
          await db
            .select({ monthlyLimit: categories.monthlyLimit, name: categories.name })
            .from(categories)
            .where(eq(categories.id, dining.id))
        )[0]

      const set = await http()
        .patch(`/api/categories/${dining.id}`)
        .send({ monthlyLimit: 300_000 })
        .expect(200)
      expect(set.body).toMatchObject({ id: dining.id, name: '외식', monthlyLimit: 300_000 })
      expect(await stored()).toEqual({ monthlyLimit: 300_000, name: '외식' })
      expect((await list()).find((c) => c.id === dining.id)?.monthlyLimit).toBe(300_000)

      // 화면은 이름·합계 제외·한도를 함께 보낸다. 한도를 빼고 보내면 한도는 그대로
      await http()
        .patch(`/api/categories/${dining.id}`)
        .send({ name: '배달', excludeFromTotal: false, monthlyLimit: 120_000 })
        .expect(200)
      expect(await stored()).toEqual({ monthlyLimit: 120_000, name: '배달' })
      await http().patch(`/api/categories/${dining.id}`).send({ icon: '배' }).expect(200)
      expect(await stored()).toEqual({ monthlyLimit: 120_000, name: '배달' })

      const cleared = await http()
        .patch(`/api/categories/${dining.id}`)
        .send({ monthlyLimit: null })
        .expect(200)
      expect(cleared.body).toMatchObject({ name: '배달', monthlyLimit: null })
      expect(await stored()).toEqual({ monthlyLimit: null, name: '배달' })
    })

    it('잘못된 한도와 수입 분류의 한도는 400과 화면과 같은 문구, 아무것도 바꾸지 않는다', async () => {
      const all = await list()
      const dining = all.find((c) => c.name === '외식')!
      const salary = all.find((c) => c.name === '급여')!
      const cases: [string, object, string][] = [
        [dining.id, { monthlyLimit: 0 }, '한도는 1원 이상 정수로 입력하세요.'],
        [dining.id, { monthlyLimit: -1 }, '한도는 1원 이상 정수로 입력하세요.'],
        [dining.id, { monthlyLimit: 1.5 }, '한도는 1원 이상 정수로 입력하세요.'],
        [dining.id, { monthlyLimit: 2_147_483_648 }, '한도는 1원 이상 정수로 입력하세요.'],
        [dining.id, { monthlyLimit: '300000' }, '한도는 1원 이상 정수로 입력하세요.'],
        [dining.id, { name: '배달', monthlyLimit: 0 }, '한도는 1원 이상 정수로 입력하세요.'],
        [salary.id, { monthlyLimit: 300_000 }, '수입 카테고리에는 한도를 둘 수 없어요.'],
      ]
      for (const [id, body, message] of cases) {
        const res = await http().patch(`/api/categories/${id}`).send(body).expect(400)
        expect(res.body).toEqual({ message })
      }
      expect(await list()).toEqual(all)
    })

    it('빈 본문은 400, 없는 분류·잘못된 id는 404', async () => {
      const dining = (await list()).find((c) => c.name === '외식')!
      await http().patch(`/api/categories/${dining.id}`).send({}).expect(400)
      for (const id of ['3f1c9a3e-8a0a-4a4f-9f5e-1c2b3d4e5f60', 'not-a-uuid']) {
        const res = await http().patch(`/api/categories/${id}`).send({ name: '새 이름' }).expect(404)
        expect(res.body).toEqual({ message: '없는 카테고리입니다.' })
      }
    })
  })
})
