import { Body, Controller, Get, Param, Patch, Post } from '@nestjs/common'
import {
  type CreateCategoryInput,
  type UpdateCategoryInput,
  createCategorySchema,
  updateCategorySchema,
} from '@gagyeboo/shared'
import { ZodValidationPipe } from '../common/zod-validation.pipe.js'
import { CategoriesService } from './categories.service.js'

@Controller('categories')
export class CategoriesController {
  constructor(private readonly categories: CategoriesService) {}

  @Get()
  list() {
    return this.categories.list()
  }

  @Post()
  create(@Body(new ZodValidationPipe(createCategorySchema)) input: CreateCategoryInput) {
    return this.categories.create(input)
  }

  @Patch(':id')
  update(
    @Param('id') id: string,
    @Body(new ZodValidationPipe(updateCategorySchema)) input: UpdateCategoryInput,
  ) {
    return this.categories.update(id, input)
  }
}
