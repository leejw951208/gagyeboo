import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  Patch,
  Post,
  Query,
} from '@nestjs/common'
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

  /**
   * 이름·합계 제외·아이콘·색·월 한도를 고친다. 아이콘·색은 null을 보내면 기본 모양으로 되돌리고,
   * 한도는 null을 보내면 지운다(지출 분류만 둘 수 있다)
   */
  @Patch(':id')
  update(
    @Param('id') id: string,
    @Body(new ZodValidationPipe(updateCategorySchema)) input: UpdateCategoryInput,
  ) {
    return this.ledger.run((l) => l.updateCategory(id, input))
  }

  /** 지우기 전에 보여 줄, 그 분류를 쓰는 내역(휴지통 제외)·반복 항목 수 */
  @Get(':id/references')
  references(@Param('id') id: string) {
    return this.ledger.run((l) => l.categoryReferences(id))
  }

  /**
   * 분류를 지운다. 내역(휴지통 포함)·반복 이력이 쓰고 있으면 moveTo(같은 유형의 다른 분류)로 옮긴 뒤 지운다.
   * 쓰는 곳이 있는데 moveTo가 없으면 400 '옮길 분류를 고르세요.'(장부 코어)
   */
  @Delete(':id')
  @HttpCode(HttpStatus.NO_CONTENT)
  async remove(@Param('id') id: string, @Query('moveTo') moveTo: unknown): Promise<void> {
    const target = typeof moveTo === 'string' && moveTo !== '' ? moveTo : null
    await this.ledger.run((l) => l.deleteCategory(id, target))
  }
}
