import { Body, Controller, Get, Inject, Param, Post, Put } from '@nestjs/common'
import { type SaveAllocationBody, saveAllocationSchema, yearMonthSchema } from '@gagyeboo/shared'
import { ZodValidationPipe } from '../common/zod-validation.pipe.js'
import { CLOCK, type Clock } from './clock.js'
import { LedgerService } from './ledger.service.js'

/** 분배: 달마다 적용되는 항목(생활비·저축 등)과 계획 금액 */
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

  /** 기본 항목으로 분배를 시작한다. 이미 시작했으면 409 */
  @Post('start')
  start() {
    return this.ledger.run((l) => l.startAllocation(this.clock.today()))
  }

  /** 이번 달부터 적용할 분배를 저장한다. 같은 달에 다시 저장하면 덮어쓴다 */
  @Put()
  save(@Body(new ZodValidationPipe(saveAllocationSchema)) body: SaveAllocationBody) {
    return this.ledger.run((l) => l.saveAllocation(body.groups, this.clock.today()))
  }
}
