import { Module } from '@nestjs/common'
import { CLOCK, systemClock } from './clock.js'
import { LedgerService } from './ledger.service.js'

/** 서버 장부: DB 저장소 + 장부 코어. 시계(CLOCK)도 여기서 준다 */
@Module({
  providers: [LedgerService, { provide: CLOCK, useValue: systemClock }],
  exports: [LedgerService, CLOCK],
})
export class LedgerModule {}
