import { join } from 'node:path'
import { drizzle } from 'drizzle-orm/node-postgres'
import { migrate } from 'drizzle-orm/node-postgres/migrator'
import { Pool } from 'pg'
import { TEST_DATABASE_URL } from './env'

/** 테스트 전에 테스트 DB에 마이그레이션을 적용한다 */
export default async function globalSetup() {
  const pool = new Pool({ connectionString: TEST_DATABASE_URL })
  try {
    await migrate(drizzle(pool), { migrationsFolder: join(__dirname, '../src/db/migrations') })
  } finally {
    await pool.end()
  }
}
