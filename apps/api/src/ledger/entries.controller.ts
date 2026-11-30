import { Controller, Get, Inject, Query } from '@nestjs/common'
import { yearMonthSchema } from '@gagyeboo/shared'
import { ZodValidationPipe } from '../common/zod-validation.pipe.js'
import { CLOCK, type Clock } from './clock.js'
import { LedgerService } from './ledger.service.js'

/** 기록 화면이 읽는 것: 월 내역, 분류 사용 횟수, 결제수단 */
@Controller()
export class EntriesController {
  constructor(
    private readonly ledger: LedgerService,
    @Inject(CLOCK) private readonly clock: Clock,
  ) {}

  /**
   * 그 달의 내역과 날짜가 오기 전인 반복 회차(예정).
   * 날짜가 된 반복 회차를 먼저 채운다. 같은 잠금 안에서 해서, 채운 회차가 바로 목록에 보인다
   */
  @Get('entries')
  entries(@Query('month', new ZodValidationPipe(yearMonthSchema)) month: string) {
    return this.ledger.run(async (l) => {
      const today = this.clock.today()
      await l.runRecurring(today)
      return l.listMonthEntries(month, today)
    })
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
