import { Controller, Get, Inject } from '@nestjs/common'
import { sql } from 'drizzle-orm'
import { DB, type Database } from '../db/db.module.js'

@Controller('health')
export class HealthController {
  constructor(@Inject(DB) private readonly db: Database) {}

  /** 서버와 DB가 살아 있는지. DB에 닿지 못하면 오류(500)가 난다 */
  @Get()
  async check() {
    await this.db.execute(sql`select 1`)
    return { status: 'ok', db: 'ok' }
  }
}
