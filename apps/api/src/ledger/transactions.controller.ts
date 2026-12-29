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
  type ApplyDraftsBody,
  type LookupDraftsBody,
  type NewRecurringRuleBody,
  type NewTransactionBody,
  type TransactionIdsBody,
  type TransactionInputBody,
  applyDraftsSchema,
  lookupDraftsSchema,
  newRecurringRuleSchema,
  newTransactionSchema,
  searchQuerySchema,
  transactionIdsSchema,
  transactionInputSchema,
} from '@gagyeboo/shared'
import { ZodValidationPipe } from '../common/zod-validation.pipe.js'
import { ReadOnly } from '../events/read-only.decorator.js'
import { CLOCK, type Clock } from './clock.js'
import { LedgerService } from './ledger.service.js'

/** 여러 건 지우기·되살리기 본문 { ids } */
const transactionIds = new ZodValidationPipe(transactionIdsSchema)

/** 내역(수입·지출 1건) 추가·고치기·지우기, 휴지통, 모든 달 검색, 붙여넣기 초안 맞춰 보기·한 번에 저장 */
@Controller('transactions')
export class TransactionsController {
  constructor(
    private readonly ledger: LedgerService,
    @Inject(CLOCK) private readonly clock: Clock,
  ) {}

  /**
   * 새 내역. 본문의 id(선택, uuid)는 화면이 정한 것이다. 그 id의 내역이 이미 있으면(휴지통 포함)
   * 아무것도 바꾸지 않고 그 내역을 201로 준다: 응답을 못 받은 화면이 다시 보내도 하나만 생긴다
   */
  @Post()
  create(@Body(new ZodValidationPipe(newTransactionSchema)) { id, ...input }: NewTransactionBody) {
    return this.ledger.run((l) => l.createTransaction(input, id))
  }

  // 아래 고정 경로(search·trash·delete·restore·lookup·apply)는 ':id' 경로보다 먼저 둔다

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

  /** 휴지통 비우기: 휴지통의 내역을 모두 실제로 지운다. 되돌릴 수 없다. 비어 있으면 아무 일 없이 204 */
  @Delete('trash')
  @HttpCode(HttpStatus.NO_CONTENT)
  async emptyTrash(): Promise<void> {
    await this.ledger.run((l) => l.emptyTrash())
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

  /**
   * 붙여넣기 초안 맞춰 보기: 초안(해석 결과만, 문자 원문은 받지 않는다)마다 추천 분류·중복 내역·취소 문자의 원래 내역을
   * 초안 순서대로 준다. 읽기만 하므로 200이고 변경 알림을 보내지 않는다. 본문 { items }는 1~50건
   */
  @Post('lookup')
  @HttpCode(HttpStatus.OK)
  @ReadOnly()
  lookup(@Body(new ZodValidationPipe(lookupDraftsSchema)) { items }: LookupDraftsBody) {
    return this.ledger.run((l) => l.lookupDrafts(items))
  }

  /**
   * 붙여넣기 초안 한 번에 저장: 새 내역 만들기·원래 내역 휴지통·원래 내역 금액 줄이기를 한 트랜잭션으로.
   * 201로 만든 내역 목록을 준다. 하나라도 틀리면 아무것도 바꾸지 않는다(없는 id는 404, 나머지는 400). 변경 알림은 한 번
   */
  @Post('apply')
  apply(@Body(new ZodValidationPipe(applyDraftsSchema)) body: ApplyDraftsBody) {
    return this.ledger.run((l) => l.applyDrafts(body))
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
