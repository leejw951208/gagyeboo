import { Body, Controller, Get, Inject, Param, Post, Put } from '@nestjs/common'
import { type SaveAllocationBody, saveAllocationSchema, yearMonthSchema } from '@gagyeboo/shared'
import { ZodValidationPipe } from '../common/zod-validation.pipe.js'
import { CLOCK, type Clock } from './clock.js'
import { LedgerService } from './ledger.service.js'

/** 분배: 달마다 적용되는 다섯 줄(공용·진우·이서·고정·저축·투자)의 계획 금액 */
@Controller('allocations')
export class AllocationsController {
  constructor(
    private readonly ledger: LedgerService,
    @Inject(CLOCK) private readonly clock: Clock,
  ) {}

  /** 그 달에 적용되는 분배(그 달이나 그 이전에 마지막으로 저장한 것)와 시작 여부 */
  @Get(':month')
  allocationFor(@Param('month', new ZodValidationPipe(yearMonthSchema)) month: string) {
    return this.ledger.run((l) => l.allocationFor(month))
  }

  /** 다섯 줄(모두 0원)로 분배를 시작한다. 이미 시작했으면 409 */
  @Post('start')
  start() {
    return this.ledger.run((l) => l.startAllocation(this.clock.today()))
  }

  /**
   * 그 달(이번 달이나 앞으로의 달)부터 적용할 분배를 저장한다. 같은 달에 다시 저장하면 덮어쓴다.
   * 따로 정해 둔 뒤 달은 그대로고, 지난달은 400
   */
  @Put(':month')
  save(
    @Param('month', new ZodValidationPipe(yearMonthSchema)) month: string,
    @Body(new ZodValidationPipe(saveAllocationSchema)) body: SaveAllocationBody,
  ) {
    return this.ledger.run((l) => l.saveAllocation(month, body.lines, this.clock.today()))
  }
}
