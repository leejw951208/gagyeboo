import { Body, Controller, Delete, HttpCode, HttpStatus, Inject, Param, Patch, Post } from '@nestjs/common'
import {
  type NewRecurringRuleBody,
  type TransactionInputBody,
  newRecurringRuleSchema,
  transactionInputSchema,
} from '@gagyeboo/shared'
import { ZodValidationPipe } from '../common/zod-validation.pipe.js'
import { CLOCK, type Clock } from './clock.js'
import { LedgerService } from './ledger.service.js'

/** 내역(수입·지출 1건) 추가·고치기·지우기 */
@Controller('transactions')
export class TransactionsController {
  constructor(
    private readonly ledger: LedgerService,
    @Inject(CLOCK) private readonly clock: Clock,
  ) {}

  @Post()
  create(@Body(new ZodValidationPipe(transactionInputSchema)) input: TransactionInputBody) {
    return this.ledger.run((l) => l.createTransaction(input))
  }

  /** 내용 전체를 바꾼다. 없는 내역은 404, 휴지통에 간 내역은 400 '이미 지워진 내역입니다.'(장부 코어) */
  @Patch(':id')
  update(
    @Param('id') id: string,
    @Body(new ZodValidationPipe(transactionInputSchema)) input: TransactionInputBody,
  ) {
    return this.ledger.run((l) => l.updateTransaction(id, input))
  }

  /**
   * 일반 내역을 반복으로 바꾼다(본문은 반복 만들기와 같다). 그 내역이 첫 회차가 되고 지난 회차는 바로 채운다.
   * 없는 내역은 404, 이미 반복 내역이면 400
   */
  @Post(':id/recurring')
  makeRecurring(
    @Param('id') id: string,
    @Body(new ZodValidationPipe(newRecurringRuleSchema)) input: NewRecurringRuleBody,
  ) {
    return this.ledger.run((l) => l.makeRecurring(id, input, this.clock.today()))
  }

  /** 휴지통으로 보낸다. 없는 내역은 404, 이미 휴지통이면 아무 일 없이 204(두 기기가 같이 지워도 오류가 아니다) */
  @Delete(':id')
  @HttpCode(HttpStatus.NO_CONTENT)
  async remove(@Param('id') id: string): Promise<void> {
    await this.ledger.run((l) => l.deleteTransaction(id))
  }
}
