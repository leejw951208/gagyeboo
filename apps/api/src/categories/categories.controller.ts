import { Body, Controller, Get, Param, Patch, Post } from '@nestjs/common'
import {
  type CreateCategoryInput,
  type UpdateCategoryInput,
  createCategorySchema,
  updateCategorySchema,
} from '@gagyeboo/shared'
import type { Category } from '@gagyeboo/shared/ledger'
import { ZodValidationPipe } from '../common/zod-validation.pipe.js'
import { LedgerService } from '../ledger/ledger.service.js'

/** 지출이 먼저, 같은 유형은 순서대로(1단계 응답 순서). 코어 목록은 순서만 본다 */
const expenseFirst = (a: Category, b: Category) =>
  (a.type === 'income' ? 1 : 0) - (b.type === 'income' ? 1 : 0) || a.sortOrder - b.sortOrder

@Controller('categories')
export class CategoriesController {
  constructor(private readonly ledger: LedgerService) {}

  /** 전체 분류. 비어 있으면(처음) 기본 분류를 채운다 */
  @Get()
  async list() {
    return (await this.ledger.run((l) => l.listCategories())).sort(expenseFirst)
  }

  /** 같은 유형 맨 뒤에 추가. 수입 분류는 합계 제외를 늘 끈다 */
  @Post()
  create(@Body(new ZodValidationPipe(createCategorySchema)) input: CreateCategoryInput) {
    return this.ledger.run((l) => l.createCategory(input))
  }

  /** 이름과 합계 제외를 고친다 */
  @Patch(':id')
  update(
    @Param('id') id: string,
    @Body(new ZodValidationPipe(updateCategorySchema)) input: UpdateCategoryInput,
  ) {
    return this.ledger.run((l) => l.updateCategory(id, input))
  }
}
