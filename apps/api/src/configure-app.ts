import type { NestExpressApplication } from '@nestjs/platform-express'
import { HttpExceptionFilter } from './common/http-exception.filter.js'

/** Nest 기본 본문 해석기를 끄고 JSON만 받는다(앱을 만들 때 넘기는 옵션) */
export const APP_OPTIONS = { bodyParser: false } as const

/**
 * main.ts와 테스트가 같이 쓰는 앱 설정.
 * 본문은 JSON만 해석한다. 폼(urlencoded) 요청은 CORS 사전 확인 없이 다른 웹사이트에서도 보낼 수 있어서,
 * 집 기기에서 연 아무 페이지의 숨은 폼이 장부를 바꾸지 못하게 받지 않는다
 */
export function configureApp(app: NestExpressApplication) {
  app.useBodyParser('json', { limit: '100kb' })
  app.setGlobalPrefix('api')
  app.useGlobalFilters(new HttpExceptionFilter())
  app.enableShutdownHooks()
}
