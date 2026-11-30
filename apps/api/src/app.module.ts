import { Module } from '@nestjs/common'
import { ScheduleModule } from '@nestjs/schedule'
import { CategoriesModule } from './categories/categories.module.js'
import { DbModule } from './db/db.module.js'
import { EventsModule } from './events/events.module.js'
import { HealthController } from './health/health.controller.js'
import { LedgerModule } from './ledger/ledger.module.js'

@Module({
  imports: [ScheduleModule.forRoot(), DbModule, EventsModule, LedgerModule, CategoriesModule],
  controllers: [HealthController],
})
export class AppModule {}
