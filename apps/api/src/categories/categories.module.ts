import { Module } from '@nestjs/common'
import { LedgerModule } from '../ledger/ledger.module.js'
import { CategoriesController } from './categories.controller.js'

@Module({
  imports: [LedgerModule],
  controllers: [CategoriesController],
})
export class CategoriesModule {}
