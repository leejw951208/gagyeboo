import type { INestApplication } from '@nestjs/common'
import type { NestExpressApplication } from '@nestjs/platform-express'
import { Test } from '@nestjs/testing'
import { sql } from 'drizzle-orm'
import { AppModule } from '../src/app.module.js'
import { APP_OPTIONS, configureApp } from '../src/configure-app.js'
import { people } from '@gagyeboo/shared'
import { DB, type Database } from '../src/db/db.module.js'
import { CLOCK, type Clock } from '../src/ledger/clock.js'

/**
 * main.ts와 같은 설정(접두사·오류 처리)으로 앱을 띄운다. clock을 주면 서버 시계를 그것으로 바꾼다.
 * webDist를 주면 그 폴더를 화면으로 낸다(실사용 구성의 WEB_DIST)
 */
export async function createTestApp(
  options: { clock?: Clock; webDist?: string } = {},
): Promise<{ app: INestApplication; db: Database }> {
  const builder = Test.createTestingModule({ imports: [AppModule] })
  if (options.clock) builder.overrideProvider(CLOCK).useValue(options.clock)
  const moduleRef = await builder.compile()
  const app = moduleRef.createNestApplication<NestExpressApplication>(APP_OPTIONS)
  configureApp(app, { webDist: options.webDist })
  await app.init()
  return { app, db: app.get<Database>(DB) }
}

/** 테스트 장부의 사람 */
const TEST_PEOPLE = [
  { id: 'jinwoo', name: '진우', sortOrder: 0 },
  { id: 'iseo', name: '이서', sortOrder: 1 },
]

/** 앱 표를 모두 비우고(마이그레이션 기록은 drizzle 스키마라 남는다) 사람 목록을 넣는다 */
export async function resetDb(db: Database, testPeople = TEST_PEOPLE) {
  const { rows } = await db.execute<{ tablename: string }>(
    sql`select tablename from pg_tables where schemaname = 'public'`,
  )
  if (rows.length === 0) return
  const names = rows.map((r) => `"${r.tablename}"`).join(', ')
  await db.execute(sql.raw(`truncate ${names} restart identity cascade`))
  if (testPeople.length > 0) await db.insert(people).values(testPeople)
}
