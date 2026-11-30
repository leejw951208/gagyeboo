import { drizzle } from 'drizzle-orm/node-postgres'
import { migrate } from 'drizzle-orm/node-postgres/migrator'
import { Pool } from 'pg'
import { migrationsDir } from '../config.js'

/**
 * 아직 적용하지 않은 마이그레이션을 적용한다(drizzle-kit migrate와 같은 기록 표를 쓴다).
 * 서버 앱과 따로 연결을 잠깐 열었다 닫는다. 앱을 만들기 전에 불러, 켜질 때의 반복 회차 채우기가 새 표를 보게 한다
 */
export async function runMigrations(url: string, folder: string = migrationsDir()): Promise<void> {
  const pool = new Pool({ connectionString: url, connectionTimeoutMillis: 5_000 })
  try {
    await migrate(drizzle(pool), { migrationsFolder: folder })
  } finally {
    await pool.end()
  }
}
