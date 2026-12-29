import { Body, Controller, Get, Inject, Param, Patch, Post } from '@nestjs/common'
import {
  type CreatePersonBody,
  type UpdatePersonBody,
  createPersonSchema,
  updatePersonSchema,
} from '@gagyeboo/shared'
import { ZodValidationPipe } from '../common/zod-validation.pipe.js'
import { CLOCK, type Clock } from './clock.js'
import { LedgerService } from './ledger.service.js'

/** 사람: 누구 몫을 나눌 때 고르는 사람 목록. 지우기는 없고 목록에서 빼기만 한다 */
@Controller('people')
export class PeopleController {
  constructor(
    private readonly ledger: LedgerService,
    @Inject(CLOCK) private readonly clock: Clock,
  ) {}

  /** 뺀 사람도 함께 준다(지난 기록의 이름) */
  @Get()
  list() {
    return this.ledger.run((l) => l.listPeople())
  }

  @Post()
  create(@Body(new ZodValidationPipe(createPersonSchema)) body: CreatePersonBody) {
    return this.ledger.run((l) => l.createPerson(body))
  }

  /** 이름 바꾸기, 목록에서 빼기·다시 추가 */
  @Patch(':id')
  update(@Param('id') id: string, @Body(new ZodValidationPipe(updatePersonSchema)) body: UpdatePersonBody) {
    return this.ledger.run((l) => l.updatePerson(id, body, this.clock.today()))
  }
}
