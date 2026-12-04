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
  Put,
} from '@nestjs/common'
import {
  type NewRecurringRuleBody,
  type TransactionInputBody,
  type UpdateRecurringRuleBody,
  isoDateSchema,
  newRecurringRuleSchema,
  ruleContentSchema,
  transactionInputSchema,
  updateRecurringRuleSchema,
} from '@gagyeboo/shared'
import type { RuleContent } from '@gagyeboo/shared/ledger'
import { ZodValidationPipe } from '../common/zod-validation.pipe.js'
import { CLOCK, type Clock } from './clock.js'
import { LedgerService } from './ledger.service.js'

/** 경로의 회차 날짜(YYYY-MM-DD) */
const occurrenceDate = new ZodValidationPipe(isoDateSchema)

/** 반복 항목과 그 회차. ':date'는 회차의 원래 날짜(occurrenceDate)다 */
@Controller('recurring-rules')
export class RecurringController {
  constructor(
    private readonly ledger: LedgerService,
    @Inject(CLOCK) private readonly clock: Clock,
  ) {}

  /** 만든 순서대로 */
  @Get()
  list() {
    return this.ledger.run((l) => l.listRecurringRules())
  }

  /** 반복 항목을 만들고, 날짜가 지난 회차는 바로 채운다 */
  @Post()
  create(@Body(new ZodValidationPipe(newRecurringRuleSchema)) input: NewRecurringRuleBody) {
    return this.ledger.run((l) => l.createRecurringRule(input, this.clock.today()))
  }

  /** 반복 항목 화면에서 고치기: 내용은 다음 회차부터, 종료 달 바꾸기 */
  @Patch(':id')
  update(
    @Param('id') id: string,
    @Body(new ZodValidationPipe(updateRecurringRuleSchema)) change: UpdateRecurringRuleBody,
  ) {
    return this.ledger.run((l) => l.updateRule(id, change, this.clock.today()))
  }

  /** 반복 끝내기: 다음 회차부터 지운다. 이미 기록된 내역은 남는다 */
  @Post(':id/end')
  @HttpCode(HttpStatus.NO_CONTENT)
  async end(@Param('id') id: string): Promise<void> {
    await this.ledger.run((l) => l.endRule(id, this.clock.today()))
  }

  /** 끝난 반복을 목록에서 지운다. 이미 기록된 내역은 그대로 */
  @Delete(':id')
  @HttpCode(HttpStatus.NO_CONTENT)
  async remove(@Param('id') id: string): Promise<void> {
    await this.ledger.run((l) => l.removeRule(id, this.clock.today()))
  }

  /** '이 내역만': 그 회차 하나만 바꾼다. 예정 회차면 고친 값으로 미리 저장한다 */
  @Put(':id/occurrences/:date')
  saveOccurrence(
    @Param('id') id: string,
    @Param('date', occurrenceDate) date: string,
    @Body(new ZodValidationPipe(transactionInputSchema)) input: TransactionInputBody,
  ) {
    return this.ledger.run((l) => l.saveOccurrence(id, date, input))
  }

  /** '이후 모두': 그 회차부터 새 내용 */
  @Put(':id/from/:date')
  updateFrom(
    @Param('id') id: string,
    @Param('date', occurrenceDate) date: string,
    @Body(new ZodValidationPipe(ruleContentSchema)) content: RuleContent,
  ) {
    return this.ledger.run((l) => l.updateFromOccurrence(id, date, content))
  }

  /** 반복 끄기: 그 회차까지 남기고 끝낸다. 그 회차와 오늘 중 늦은 날 다음 회차부터 지우고, 기록된 내역은 남긴다 */
  @Post(':id/occurrences/:date/end')
  @HttpCode(HttpStatus.NO_CONTENT)
  async endAfter(
    @Param('id') id: string,
    @Param('date', occurrenceDate) date: string,
  ): Promise<void> {
    await this.ledger.run((l) => l.endRuleAfter(id, date, this.clock.today()))
  }

  /**
   * '이 회차만 건너뛰기': 그 회차 하나만 휴지통으로 보내고 반복은 그대로 이어 간다. 200으로 건너뛴 내역(휴지통 상태)을 준다.
   * 예정 회차는 그 회차 내용으로 만들어 바로 휴지통에 넣는다. 이미 휴지통이면 그 내역을 그대로 준다
   */
  @Post(':id/occurrences/:date/skip')
  @HttpCode(HttpStatus.OK)
  skip(@Param('id') id: string, @Param('date', occurrenceDate) date: string) {
    return this.ledger.run((l) => l.skipOccurrence(id, date))
  }

  /** 그 회차부터 지우기 전에 보여 줄 안내 */
  @Get(':id/occurrences/:date/delete-preview')
  previewDelete(@Param('id') id: string, @Param('date', occurrenceDate) date: string) {
    return this.ledger.run((l) => l.previewDeleteFrom(id, date, this.clock.today()))
  }

  /** 그 회차부터 이후를 모두 지우고 반복을 끝낸다. 첫 회차면 반복 항목이 없어진다 */
  @Delete(':id/occurrences/:date')
  @HttpCode(HttpStatus.NO_CONTENT)
  async deleteFrom(
    @Param('id') id: string,
    @Param('date', occurrenceDate) date: string,
  ): Promise<void> {
    await this.ledger.run((l) => l.deleteFromOccurrence(id, date))
  }
}
