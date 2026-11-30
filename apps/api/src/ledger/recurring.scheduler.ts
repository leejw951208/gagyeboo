import { Inject, Injectable, Logger, type OnApplicationBootstrap } from '@nestjs/common'
import { Cron } from '@nestjs/schedule'
import { EventsService } from '../events/events.service.js'
import { CLOCK, type Clock } from './clock.js'
import { LedgerService } from './ledger.service.js'

/** 날짜가 된 반복 회차를 켜질 때와 매일 0시(한국 시간)에 채운다. 화면을 열지 않아도 거래가 쌓이게 한다 */
@Injectable()
export class RecurringScheduler implements OnApplicationBootstrap {
  private readonly logger = new Logger('RecurringScheduler')

  constructor(
    private readonly ledger: LedgerService,
    private readonly events: EventsService,
    @Inject(CLOCK) private readonly clock: Clock,
  ) {}

  async onApplicationBootstrap() {
    await this.fill()
  }

  @Cron('0 0 * * *', { timeZone: 'Asia/Seoul' })
  async fill(): Promise<number> {
    try {
      const created = await this.ledger.run((l) => l.runRecurring(this.clock.today()))
      if (created > 0) this.events.changed()
      return created
    } catch (error) {
      // 한 번 실패해도 서버는 계속 돈다. 다음 0시나 화면 조회 때 다시 채운다
      this.logger.error(error)
      return 0
    }
  }
}
