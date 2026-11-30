import type { NestExpressApplication } from '@nestjs/platform-express'
import type { NextFunction, Request, Response } from 'express'
import { HttpExceptionFilter } from './common/http-exception.filter.js'

/** Nest 기본 본문 해석기를 끄고 JSON만 받는다(앱을 만들 때 넘기는 옵션) */
export const APP_OPTIONS = { bodyParser: false } as const

/**
 * main.ts와 테스트가 같이 쓰는 앱 설정.
 * 본문은 JSON만 해석한다. 폼(urlencoded) 요청은 CORS 사전 확인 없이 다른 웹사이트에서도 보낼 수 있어서,
 * 집 기기에서 연 아무 페이지의 숨은 폼이 장부를 바꾸지 못하게 받지 않는다
 */
export function configureApp(app: NestExpressApplication) {
  // 본문 없는 POST나 text/plain POST도 사전 확인 없는 단순 요청이라 다른 사이트가 보낼 수 있다.
  // 본문이 필요 없는 POST(분배 시작, 반복 끝내기)까지 막으려고 라우팅 전에 JSON이 아니면 돌려보낸다
  app.use((req: Request, res: Response, next: NextFunction) => {
    const type = req.headers['content-type']?.split(';')[0].trim().toLowerCase()
    if (req.method === 'POST' && type !== 'application/json') {
      res.status(415).json({ message: '요청 형식을 확인하세요.' })
      return
    }
    next()
  })
  app.useBodyParser('json', { limit: '100kb' })
  app.setGlobalPrefix('api')
  app.useGlobalFilters(new HttpExceptionFilter())
  app.enableShutdownHooks()
}
