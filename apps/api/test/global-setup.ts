import { join } from 'node:path'
import { drizzle } from 'drizzle-orm/node-postgres'
import { migrate } from 'drizzle-orm/node-postgres/migrator'
import { Pool } from 'pg'

// globalSetup은 Jest의 모듈 매핑 밖에서 돌아 test/env.ts를 가져올 수 없다. 주소는 env.ts와 같게 둔다
const TEST_DATABASE_URL = 'postgres://gagyeboo:gagyeboo@127.0.0.1:5432/gagyeboo_test'

/** 테스트 전에 테스트 DB에 마이그레이션을 적용한다 */
export default async function globalSetup() {
  const pool = new Pool({ connectionString: TEST_DATABASE_URL })
  try {
    await migrate(drizzle(pool), { migrationsFolder: join(import.meta.dirname, '../src/db/migrations') })
  } finally {
    await pool.end()
  }
}
