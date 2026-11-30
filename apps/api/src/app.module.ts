import { Module } from '@nestjs/common'
import { CategoriesModule } from './categories/categories.module.js'
import { DbModule } from './db/db.module.js'
import { HealthController } from './health/health.controller.js'

@Module({
  imports: [DbModule, CategoriesModule],
  controllers: [HealthController],
})
export class AppModule {}
