import type { INestApplication } from '@nestjs/common'
import type { NestExpressApplication } from '@nestjs/platform-express'
import { Test } from '@nestjs/testing'
import { sql } from 'drizzle-orm'
import { AppModule } from '../src/app.module.js'
import { APP_OPTIONS, configureApp } from '../src/configure-app.js'
import { DB, type Database } from '../src/db/db.module.js'

/** main.ts와 같은 설정(접두사·오류 처리)으로 앱을 띄운다 */
export async function createTestApp(): Promise<{ app: INestApplication; db: Database }> {
  const moduleRef = await Test.createTestingModule({ imports: [AppModule] }).compile()
  const app = moduleRef.createNestApplication<NestExpressApplication>(APP_OPTIONS)
  configureApp(app)
  await app.init()
  return { app, db: app.get<Database>(DB) }
}

/** 앱 표를 모두 비운다(마이그레이션 기록은 drizzle 스키마라 남는다) */
export async function resetDb(db: Database) {
  const { rows } = await db.execute<{ tablename: string }>(
    sql`select tablename from pg_tables where schemaname = 'public'`,
  )
  if (rows.length === 0) return
  const names = rows.map((r) => `"${r.tablename}"`).join(', ')
  await db.execute(sql.raw(`truncate ${names} restart identity cascade`))
}
