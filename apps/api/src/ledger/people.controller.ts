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
  type CreatePersonBody,
  type UpdatePersonBody,
  createPersonSchema,
  updatePersonSchema,
} from '@gagyeboo/shared'
import { ZodValidationPipe } from '../common/zod-validation.pipe.js'
import { CLOCK, type Clock } from './clock.js'
import { LedgerService } from './ledger.service.js'

/** 사람: 누구 몫을 나눌 때 고르는 사람 목록 */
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

  /** 완전히 지우기 전에 보여 줄, 그 사람 몫의 내역·휴지통 내역·반복 항목 수 */
  @Get(':id/references')
  references(@Param('id') id: string) {
    return this.ledger.run((l) => l.personReferences(id))
  }

  /** 완전히 지운다. 그 사람 몫의 기록이 있으면 moveTo('shared'나 다른 사람 id)로 옮긴 뒤 지운다. 없으면 400 */
  @Delete(':id')
  @HttpCode(HttpStatus.NO_CONTENT)
  async remove(@Param('id') id: string, @Query('moveTo') moveTo: unknown): Promise<void> {
    const target = typeof moveTo === 'string' && moveTo !== '' ? moveTo : null
    await this.ledger.run((l) => l.deletePerson(id, target))
  }
}
