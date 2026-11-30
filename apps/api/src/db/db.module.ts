import { Global, Inject, Logger, Module, type OnApplicationShutdown } from '@nestjs/common'
import { tables } from '@gagyeboo/shared/schema'
import { drizzle, type NodePgDatabase } from 'drizzle-orm/node-postgres'
import { Pool } from 'pg'
import { databaseUrl } from '../config.js'

export const DB = Symbol('DB')
const PG_POOL = Symbol('PG_POOL')

export type Database = NodePgDatabase<typeof tables>

/**
 * DB 연결 풀. 쉬고 있던 연결이 끊기면(DB 재시작 등) 풀이 'error'를 내는데,
 * 받는 곳이 없으면 서버 프로세스가 죽는다. 로그만 남기고, 다음 요청 때 새로 연결한다
 */
function createPool(): Pool {
  const pool = new Pool({ connectionString: databaseUrl(), connectionTimeoutMillis: 5_000 })
  const logger = new Logger('DbPool')
  pool.on('error', (error) => logger.warn(`쉬던 DB 연결이 끊겼어요: ${error.message}`))
  return pool
}

/** Drizzle DB 연결. 어디서든 `@Inject(DB)`로 받는다 */
@Global()
@Module({
  providers: [
    { provide: PG_POOL, useFactory: createPool },
    { provide: DB, inject: [PG_POOL], useFactory: (pool: Pool) => drizzle(pool, { schema: tables }) },
  ],
  exports: [DB],
})
export class DbModule implements OnApplicationShutdown {
  constructor(@Inject(PG_POOL) private readonly pool: Pool) {}

  async onApplicationShutdown() {
    await this.pool.end()
  }
}
