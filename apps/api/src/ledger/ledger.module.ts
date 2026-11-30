import { Module } from '@nestjs/common'
import { AllocationsController } from './allocations.controller.js'
import { CLOCK, systemClock } from './clock.js'
import { EntriesController } from './entries.controller.js'
import { LedgerService } from './ledger.service.js'
import { RecurringController } from './recurring.controller.js'
import { TransactionsController } from './transactions.controller.js'

/** 서버 장부: DB 저장소 + 장부 코어와 그 API(내역·반복·분배). 시계(CLOCK)도 여기서 준다 */
@Module({
  controllers: [EntriesController, TransactionsController, RecurringController, AllocationsController],
  providers: [LedgerService, { provide: CLOCK, useValue: systemClock }],
  exports: [LedgerService, CLOCK],
})
export class LedgerModule {}
