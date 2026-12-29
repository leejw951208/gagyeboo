import { Module } from '@nestjs/common'
import { EventsModule } from '../events/events.module.js'
import { AllocationsController } from './allocations.controller.js'
import { CLOCK, systemClock } from './clock.js'
import { EntriesController } from './entries.controller.js'
import { ImportController } from './import.controller.js'
import { LedgerService } from './ledger.service.js'
import { PeopleController } from './people.controller.js'
import { RecurringController } from './recurring.controller.js'
import { RecurringScheduler } from './recurring.scheduler.js'
import { StatsController } from './stats.controller.js'
import { TransactionsController } from './transactions.controller.js'

/** 서버 장부: DB 저장소 + 장부 코어와 그 API(내역·반복·분배·통계·옛 기록 가져오기). 시계(CLOCK)도 여기서 준다 */
@Module({
  imports: [EventsModule],
  controllers: [
    EntriesController,
    TransactionsController,
    RecurringController,
    PeopleController,
    AllocationsController,
    ImportController,
    StatsController,
  ],
  providers: [LedgerService, RecurringScheduler, { provide: CLOCK, useValue: systemClock }],
  exports: [LedgerService, CLOCK],
})
export class LedgerModule {}
