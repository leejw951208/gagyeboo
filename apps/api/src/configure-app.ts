import { basename, join, relative, sep } from 'node:path'
import type { NestExpressApplication } from '@nestjs/platform-express'
import type { NextFunction, Request, Response } from 'express'
import type { IncomingMessage } from 'node:http'
import { HttpExceptionFilter } from './common/http-exception.filter.js'
import { IMPORT_PATH } from './ledger/import.controller.js'

/** Nest 기본 본문 해석기를 끄고 JSON만 받는다(앱을 만들 때 넘기는 옵션) */
export const APP_OPTIONS = { bodyParser: false } as const

/** 보통 요청의 본문 한도 */
const BODY_LIMIT = '100kb'
/**
 * 옛 기록 가져오기 본문 한도. 브라우저 저장소(localStorage)는 사이트마다 몇 MB까지라
 * 오래 쓴 장부 전체도 이 안에 든다
 */
const IMPORT_BODY_LIMIT = '10mb'

export interface AppConfig {
  /** 화면 빌드 폴더(apps/web/dist). 주면 그 화면을 `/`에서 낸다(실사용 구성) */
  webDist?: string
}

const contentTypeOf = (req: IncomingMessage) =>
  req.headers['content-type']?.split(';')[0].trim().toLowerCase()

const pathOf = (req: IncomingMessage) => (req.url ?? '').split('?')[0]

const isApiPath = (path: string) => path === '/api' || path.startsWith('/api/')

/**
 * main.ts와 테스트가 같이 쓰는 앱 설정.
 * 본문은 JSON만 해석한다. 폼(urlencoded) 요청은 CORS 사전 확인 없이 다른 웹사이트에서도 보낼 수 있어서,
 * 집 기기에서 연 아무 페이지의 숨은 폼이 장부를 바꾸지 못하게 받지 않는다
 */
export function configureApp(app: NestExpressApplication, config: AppConfig = {}) {
  // 본문 없는 POST나 text/plain POST도 사전 확인 없는 단순 요청이라 다른 사이트가 보낼 수 있다.
  // 본문이 필요 없는 POST(분배 시작, 반복 끝내기)까지 막으려고 라우팅 전에 JSON이 아니면 돌려보낸다
  app.use((req: Request, res: Response, next: NextFunction) => {
    if (req.method === 'POST' && contentTypeOf(req) !== 'application/json') {
      res.status(415).json({ message: '요청 형식을 확인하세요.' })
      return
    }
    next()
  })
  // 옛 기록 가져오기만 큰 본문을 받는다. 먼저 해석한 본문은 아래 해석기가 다시 읽지 않는다
  app.useBodyParser('json', {
    limit: IMPORT_BODY_LIMIT,
    type: (req: IncomingMessage) =>
      pathOf(req) === IMPORT_PATH && contentTypeOf(req) === 'application/json',
  })
  app.useBodyParser('json', { limit: BODY_LIMIT })
  app.setGlobalPrefix('api')
  if (config.webDist) serveWeb(app, config.webDist)
  app.useGlobalFilters(new HttpExceptionFilter())
  app.enableShutdownHooks()
}

/** 언제나 새로 확인해야 하는 화면 파일: 첫 화면과 서비스 워커(바뀌면 바로 새 화면으로 갈아타게) */
const NO_CACHE_FILES = new Set(['index.html', 'sw.js', 'registerSW.js', 'manifest.webmanifest'])
/** Vite가 내용 해시를 붙여 내는 폴더. 이름이 같으면 내용도 같다 */
const HASHED_DIR = 'assets'

/**
 * 화면 빌드(dir)를 `/`에서 낸다. `/api`가 아닌 GET·HEAD 중 파일이 없는 경로(`/calendar` 같은 화면 주소)는
 * index.html을 준다. 확장자가 있는 경로(없는 .js 등)는 화면으로 바꾸지 않고 404로 둔다.
 * `/api` 아래는 손대지 않아 없는 주소도 늘 JSON 404다
 */
function serveWeb(app: NestExpressApplication, dir: string) {
  const index = join(dir, 'index.html')
  app.useStaticAssets(dir, {
    setHeaders: (res: Response, file: string) => {
      if (NO_CACHE_FILES.has(basename(file))) {
        res.setHeader('Cache-Control', 'no-cache')
      } else if (relative(dir, file).split(sep)[0] === HASHED_DIR) {
        res.setHeader('Cache-Control', 'public, max-age=31536000, immutable')
      }
    },
  })
  app.use((req: Request, res: Response, next: NextFunction) => {
    const path = pathOf(req)
    const isPage = (req.method === 'GET' || req.method === 'HEAD') && !isApiPath(path)
    if (!isPage || basename(path).includes('.')) {
      next()
      return
    }
    res.setHeader('Cache-Control', 'no-cache')
    res.sendFile(index, (error) => {
      if (error && !res.headersSent) next(error)
    })
  })
}
