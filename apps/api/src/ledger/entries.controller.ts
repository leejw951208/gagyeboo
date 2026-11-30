import { Controller, Get, Inject, Query } from '@nestjs/common'
import { yearMonthSchema } from '@gagyeboo/shared'
import { EventsService } from '../events/events.service.js'
import { ZodValidationPipe } from '../common/zod-validation.pipe.js'
import { CLOCK, type Clock } from './clock.js'
import { LedgerService } from './ledger.service.js'

/** 기록 화면이 읽는 것: 월 내역, 분류 사용 횟수, 결제수단 */
@Controller()
export class EntriesController {
  constructor(
    private readonly ledger: LedgerService,
    private readonly events: EventsService,
    @Inject(CLOCK) private readonly clock: Clock,
  ) {}

  /**
   * 그 달의 내역과 날짜가 오기 전인 반복 회차(예정).
   * 날짜가 된 반복 회차를 먼저 채운다. 같은 잠금 안에서 해서, 채운 회차가 바로 목록에 보인다
   */
  @Get('entries')
  async entries(@Query('month', new ZodValidationPipe(yearMonthSchema)) month: string) {
    const { filled, list } = await this.ledger.run(async (l) => {
      const today = this.clock.today()
      const filled = await l.runRecurring(today)
      return { filled, list: await l.listMonthEntries(month, today) }
    })
    // 조회하다 새 회차가 만들어졌으면 다른 기기 화면도 다시 불러오게 한다(커밋된 뒤에 알린다)
    if (filled > 0) this.events.changed()
    return list
  }

  /** 분류 id별 사용 횟수(휴지통 제외). 입력 화면에서 자주 쓴 분류를 앞에 둔다 */
  @Get('category-usage')
  categoryUsage() {
    return this.ledger.run((l) => l.categoryUsage())
  }

  /** 지금까지 쓴 결제수단 라벨. 최근에 쓴 것부터 */
  @Get('payment-methods')
  paymentMethods() {
    return this.ledger.run((l) => l.paymentMethods())
  }
}
