import { existsSync } from 'node:fs'
import { join } from 'node:path'
import { Pool } from 'pg'
import { migrationsDir, runMigrationsOnStart, webDist } from '../src/config.js'
import { runMigrations } from '../src/db/migrate.js'
import { TEST_DATABASE_URL } from './env.js'

/** 켜질 때 마이그레이션(RUN_MIGRATIONS=true)을 확인하려고 잠깐 만들었다 지우는 빈 DB */
const FRESH_DB = 'gagyeboo_test_migrate'
const freshUrl = TEST_DATABASE_URL.replace(/\/[^/]+$/, `/${FRESH_DB}`)

describe('시작 시 마이그레이션', () => {
  const admin = new Pool({ connectionString: TEST_DATABASE_URL })
  const env = { ...process.env }

  afterEach(() => {
    process.env = { ...env }
  })

  afterAll(async () => {
    await admin.query(`drop database if exists ${FRESH_DB} with (force)`)
    await admin.end()
  })

  it('RUN_MIGRATIONS=true일 때만 켠다', () => {
    delete process.env.RUN_MIGRATIONS
    expect(runMigrationsOnStart()).toBe(false)
    process.env.RUN_MIGRATIONS = 'false'
    expect(runMigrationsOnStart()).toBe(false)
    process.env.RUN_MIGRATIONS = 'true'
    expect(runMigrationsOnStart()).toBe(true)
  })

  it('폴더는 기본이 이 앱의 db/migrations이고, MIGRATIONS_DIR로 바꿀 수 있다', () => {
    delete process.env.MIGRATIONS_DIR
    expect(existsSync(join(migrationsDir(), 'meta', '_journal.json'))).toBe(true)
    process.env.MIGRATIONS_DIR = '/srv/migrations'
    expect(migrationsDir()).toBe('/srv/migrations')
  })

  it('WEB_DIST는 비어 있으면 없는 것으로 본다', () => {
    delete process.env.WEB_DIST
    expect(webDist()).toBeUndefined()
    process.env.WEB_DIST = ''
    expect(webDist()).toBeUndefined()
    process.env.WEB_DIST = '/srv/web'
    expect(webDist()).toBe('/srv/web')
  })

  it('빈 DB에 표를 만들고, 다시 돌려도 아무 일 없다', async () => {
    await admin.query(`drop database if exists ${FRESH_DB} with (force)`)
    await admin.query(`create database ${FRESH_DB}`)
    await runMigrations(freshUrl)
    await runMigrations(freshUrl)
    const fresh = new Pool({ connectionString: freshUrl })
    try {
      const { rows } = await fresh.query<{ tablename: string }>(
        `select tablename from pg_tables where schemaname = 'public' order by tablename`,
      )
      expect(rows.map((r) => r.tablename)).toEqual([
        'allocations',
        'categories',
        'recurring_rule_values',
        'recurring_rules',
        'transactions',
      ])
      // 분류 아이콘·색(0003): 기본값 없이 null을 허용한다(null = 기본 모양)
      const style = await fresh.query<{ column_name: string; is_nullable: string; column_default: string | null }>(
        `select column_name, is_nullable, column_default from information_schema.columns
         where table_name = 'categories' and column_name in ('icon', 'color') order by column_name`,
      )
      expect(style.rows).toEqual([
        { column_name: 'color', is_nullable: 'YES', column_default: null },
        { column_name: 'icon', is_nullable: 'YES', column_default: null },
      ])
      // 분류 월 한도(0004): 원 단위 정수, 기본값 없이 null을 허용한다(null = 한도 없음)
      const limit = await fresh.query<{ data_type: string; is_nullable: string; column_default: string | null }>(
        `select data_type, is_nullable, column_default from information_schema.columns
         where table_name = 'categories' and column_name = 'monthly_limit'`,
      )
      expect(limit.rows).toEqual([{ data_type: 'integer', is_nullable: 'YES', column_default: null }])
      // 내역 가맹점(0005): 글자, 기본값 없이 null을 허용한다(null = 가맹점 없음)
      const merchant = await fresh.query<{ data_type: string; is_nullable: string; column_default: string | null }>(
        `select data_type, is_nullable, column_default from information_schema.columns
         where table_name = 'transactions' and column_name = 'merchant'`,
      )
      expect(merchant.rows).toEqual([{ data_type: 'text', is_nullable: 'YES', column_default: null }])
      // 누구 몫(0006): 진우·이서·공용 enum, null 없이 기본은 공용(이미 있던 줄도 공용으로 채워진다)
      const owner = await fresh.query<{
        table_name: string
        udt_name: string
        is_nullable: string
        column_default: string | null
      }>(
        `select table_name, udt_name, is_nullable, column_default from information_schema.columns
         where table_schema = 'public' and column_name = 'owner' order by table_name`,
      )
      expect(owner.rows).toEqual(
        ['recurring_rule_values', 'transactions'].map((table_name) => ({
          table_name,
          udt_name: 'transaction_owner',
          is_nullable: 'NO',
          column_default: "'shared'::transaction_owner",
        })),
      )
      const ownerValues = await fresh.query<{ value: string }>(
        `select unnest(enum_range(null::transaction_owner))::text as value`,
      )
      expect(ownerValues.rows.map((r) => r.value)).toEqual(['jinwoo', 'iseo', 'shared'])
    } finally {
      await fresh.end()
    }
  })
})
