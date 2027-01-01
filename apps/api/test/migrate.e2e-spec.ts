import { existsSync } from 'node:fs'
import { cp, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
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
        'people',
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
      // 누구 몫(0008): 공용('shared') 또는 사람 id라 글자, null 없이 기본은 공용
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
          udt_name: 'text',
          is_nullable: 'NO',
          column_default: "'shared'::text",
        })),
      )
      // 빈 장부에는 예전 사람을 넣지 않는다(0009). 기본 사람은 서버가 처음 읽을 때 넣는다
      expect((await fresh.query('select id from people')).rows).toEqual([])
    } finally {
      await fresh.end()
    }
  })

  it('쓰던 장부(0007까지)를 올리면 기록의 몫은 그대로고 진우·이서가 사람 목록에 들어간다', async () => {
    await admin.query(`drop database if exists ${FRESH_DB} with (force)`)
    await admin.query(`create database ${FRESH_DB}`)
    // 0007까지만 담은 마이그레이션 폴더로 예전 장부를 만든다
    const old = await mkdtemp(join(tmpdir(), 'gagyeboo-migrations-'))
    await cp(migrationsDir(), old, { recursive: true })
    const journalPath = join(old, 'meta', '_journal.json')
    const journal = JSON.parse(await readFile(journalPath, 'utf8')) as { entries: { idx: number }[] }
    journal.entries = journal.entries.filter((e) => e.idx <= 7)
    await writeFile(journalPath, JSON.stringify(journal))
    await runMigrations(freshUrl, old)
    await rm(old, { recursive: true })
    const db = new Pool({ connectionString: freshUrl })
    try {
      await db.query(`insert into categories (type, name, sort_order) values ('expense', '식비', 0)`)
      await db.query(
        `insert into transactions (id, type, amount, date, category_id, owner, created_at, updated_at)
         select gen_random_uuid(), 'expense', 1000, '2026-12-01', c.id, o.owner::transaction_owner, now(), now()
         from categories c, (values ('iseo'), ('jinwoo'), ('shared')) as o(owner)`,
      )
      await runMigrations(freshUrl)
      expect((await db.query('select owner from transactions order by owner')).rows.map((r) => r.owner)).toEqual([
        'iseo',
        'jinwoo',
        'shared',
      ])
      expect((await db.query('select id, name, hidden_month from people order by sort_order')).rows).toEqual([
        { id: 'jinwoo', name: '진우', hidden_month: null },
        { id: 'iseo', name: '이서', hidden_month: null },
      ])
    } finally {
      await db.end()
    }
  })

  it('쓰던 장부(0010까지)를 올리면 공용 몫 지출 자동 기록만 고정비로 켜진다', async () => {
    await admin.query(`drop database if exists ${FRESH_DB} with (force)`)
    await admin.query(`create database ${FRESH_DB}`)
    const old = await mkdtemp(join(tmpdir(), 'gagyeboo-migrations-'))
    await cp(migrationsDir(), old, { recursive: true })
    const journalPath = join(old, 'meta', '_journal.json')
    const journal = JSON.parse(await readFile(journalPath, 'utf8')) as { entries: { idx: number }[] }
    journal.entries = journal.entries.filter((e) => e.idx <= 10)
    await writeFile(journalPath, JSON.stringify(journal))
    await runMigrations(freshUrl, old)
    await rm(old, { recursive: true })
    const db = new Pool({ connectionString: freshUrl })
    try {
      await db.query(`insert into categories (type, name, sort_order) values ('expense', '주거', 0), ('income', '급여', 0)`)
      for (const [memo, type, owner] of [
        ['월세', 'expense', 'shared'],
        ['통신', 'expense', 'jinwoo'],
        ['월급', 'income', 'shared'],
      ]) {
        await db.query(
          `with r as (
             insert into recurring_rules (id, frequency, anchor_date, created_at, updated_at)
             values (gen_random_uuid(), 'monthly', '2026-12-01', now(), now()) returning id
           )
           insert into recurring_rule_values (rule_id, "from", type, amount, category_id, memo, owner)
           select r.id, '2026-12-01', c.type, 1000, c.id, $1, $3 from r, categories c where c.type = $2::transaction_type`,
          [memo, type, owner],
        )
      }
      await runMigrations(freshUrl)
      const { rows } = await db.query(
        `select v.memo from recurring_rules r join recurring_rule_values v on v.rule_id = r.id where r.fixed_cost`,
      )
      expect(rows).toEqual([{ memo: '월세' }])
    } finally {
      await db.end()
    }
  })
})
