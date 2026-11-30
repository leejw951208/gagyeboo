import { Module } from '@nestjs/common'
import { CategoriesModule } from './categories/categories.module.js'
import { DbModule } from './db/db.module.js'
import { HealthController } from './health/health.controller.js'
import { LedgerModule } from './ledger/ledger.module.js'

@Module({
  imports: [DbModule, LedgerModule, CategoriesModule],
  controllers: [HealthController],
})
export class AppModule {}
