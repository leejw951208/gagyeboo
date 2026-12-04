import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  HttpStatus,
  Inject,
  Param,
  Patch,
  Post,
  Query,
} from '@nestjs/common'
import {
  type NewRecurringRuleBody,
  type TransactionIdsBody,
  type TransactionInputBody,
  newRecurringRuleSchema,
  searchQuerySchema,
  transactionIdsSchema,
  transactionInputSchema,
} from '@gagyeboo/shared'
import { ZodValidationPipe } from '../common/zod-validation.pipe.js'
import { CLOCK, type Clock } from './clock.js'
import { LedgerService } from './ledger.service.js'

/** 여러 건 지우기·되살리기 본문 { ids } */
const transactionIds = new ZodValidationPipe(transactionIdsSchema)

/** 내역(수입·지출 1건) 추가·고치기·지우기, 휴지통, 모든 달 검색 */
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

  // 아래 고정 경로(search·trash·delete·restore)는 ':id' 경로보다 먼저 둔다

  /**
   * 모든 달 검색: 살아 있는 저장 내역 중 메모·결제수단·분류 이름에 검색어가 들어 있는 것(숫자면 금액이 같은 것도).
   * { items(거래일이 늦은 순서로 최대 200건), total(맞는 내역 전체 수) }. 검색어는 앞뒤 공백을 뺀 1~50자, 아니면 400
   */
  @Get('search')
  search(@Query('q', new ZodValidationPipe(searchQuerySchema)) q: string) {
    return this.ledger.run((l) => l.searchEntries(q, this.clock.today()))
  }

  /** 휴지통: 지운 내역을 지운 시각이 늦은 순서로(반복 회차 포함) */
  @Get('trash')
  trash() {
    return this.ledger.run((l) => l.listTrash())
  }

  /**
   * 여러 건을 한 번에 휴지통으로. 없는 id가 하나라도 있으면 아무것도 바꾸지 않고 404.
   * 이미 휴지통인 내역과 계산한 예정 회차 id는 건너뛴다
   */
  @Post('delete')
  @HttpCode(HttpStatus.NO_CONTENT)
  async removeMany(@Body(transactionIds) { ids }: TransactionIdsBody): Promise<void> {
    await this.ledger.run((l) => l.deleteTransactions(ids))
  }

  /** 휴지통에서 되살린다. 없는 id가 하나라도 있으면 아무것도 바꾸지 않고 404, 이미 살아 있는 내역은 그대로 */
  @Post('restore')
  @HttpCode(HttpStatus.NO_CONTENT)
  async restore(@Body(transactionIds) { ids }: TransactionIdsBody): Promise<void> {
    await this.ledger.run((l) => l.restoreTransactions(ids))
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
