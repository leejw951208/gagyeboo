import { Controller, Get, Inject, Query } from '@nestjs/common'
import { yearMonthSchema } from '@gagyeboo/shared'
import { STATS_MONTHS } from '@gagyeboo/shared/ledger'
import { ZodValidationPipe } from '../common/zod-validation.pipe.js'
import { CLOCK, type Clock } from './clock.js'
import { LedgerService } from './ledger.service.js'

/** 통계 탭이 읽는 것. 고정·변동 지출과 살림 습관은 화면이 그달 내역(GET /api/entries)으로 센다 */
@Controller('stats')
export class StatsController {
  constructor(
    private readonly ledger: LedgerService,
    @Inject(CLOCK) private readonly clock: Clock,
  ) {}

  /**
   * 보는 달(end)과 그 앞 5개월의 달별 수입·지출 합계. 오래된 달부터 6개.
   * 월 요약과 같은 규칙이고, 예정 판정은 서버의 오늘로 한다. 반복 회차를 채우지는 않는다(읽기만)
   */
  @Get('months')
  months(@Query('end', new ZodValidationPipe(yearMonthSchema)) end: string) {
    return this.ledger.run((l) => l.monthTotals(end, STATS_MONTHS, this.clock.today()))
  }
}
