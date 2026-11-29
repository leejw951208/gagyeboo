import { Global, Inject, Module, type OnApplicationShutdown } from '@nestjs/common'
import { tables } from '@gagyeboo/shared/schema'
import { drizzle, type NodePgDatabase } from 'drizzle-orm/node-postgres'
import { Pool } from 'pg'
import { databaseUrl } from '../config.js'

export const DB = Symbol('DB')
const PG_POOL = Symbol('PG_POOL')

export type Database = NodePgDatabase<typeof tables>

/** Drizzle DB 연결. 어디서든 `@Inject(DB)`로 받는다 */
@Global()
@Module({
  providers: [
    { provide: PG_POOL, useFactory: () => new Pool({ connectionString: databaseUrl() }) },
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
