import type { INestApplication } from '@nestjs/common'
import { HttpExceptionFilter } from './common/http-exception.filter.js'

/** main.ts와 테스트가 같이 쓰는 앱 설정 */
export function configureApp(app: INestApplication) {
  app.setGlobalPrefix('api')
  app.useGlobalFilters(new HttpExceptionFilter())
  app.enableShutdownHooks()
}
