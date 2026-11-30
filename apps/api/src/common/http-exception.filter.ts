import {
  type ArgumentsHost,
  Catch,
  type ExceptionFilter,
  HttpException,
  Logger,
} from '@nestjs/common'
import { LedgerError, type LedgerErrorKind } from '@gagyeboo/shared/ledger'
import type { Response } from 'express'

/** 장부 코어 오류 종류별 상태 코드 */
const LEDGER_STATUS: Record<LedgerErrorKind, number> = {
  invalid: 400,
  not_found: 404,
  conflict: 409,
}

/** 본문 해석기(body-parser) 오류 종류별 문구. 화면에는 늘 한국어로 보여 준다 */
const BODY_PARSER_MESSAGES: Record<string, string> = {
  'entity.parse.failed': '요청 형식을 확인하세요.',
  'entity.too.large': '요청이 너무 커요.',
  'encoding.unsupported': '요청 형식을 확인하세요.',
  'charset.unsupported': '요청 형식을 확인하세요.',
}

/** body-parser 오류는 { type, status } 모양이고, Nest가 BadRequestException의 cause로 감싸 넘긴다 */
function bodyParserError(exception: unknown): { status: number; message: string } | null {
  const wrapped = exception as { cause?: unknown }
  const e = (wrapped?.cause ?? exception) as { type?: unknown; status?: unknown }
  if (typeof e?.type !== 'string' || !(e.type in BODY_PARSER_MESSAGES)) return null
  const status = typeof e.status === 'number' ? e.status : 400
  return { status, message: BODY_PARSER_MESSAGES[e.type] }
}

/** pg 유니크 위반 코드 */
const UNIQUE_VIOLATION = '23505'

/** DB 유니크 위반인지. Drizzle은 pg 오류를 DrizzleQueryError의 cause로 감싸 넘긴다 */
function isUniqueViolation(exception: unknown): boolean {
  const codeOf = (e: unknown) => (e as { code?: unknown } | null)?.code
  return (
    codeOf(exception) === UNIQUE_VIOLATION ||
    codeOf((exception as { cause?: unknown } | null)?.cause) === UNIQUE_VIOLATION
  )
}

/**
 * 오류 응답을 `{ message }` 하나로 맞춘다. 화면은 message를 그대로 보여 준다.
 * 장부 코어 오류(LedgerError)는 종류에 맞는 상태 코드(400·404·409)로 답한다.
 * DB 유니크 위반은 409로 답한다. 보통은 장부 코어가 먼저 더 친절한 문구로 막고, 이것은 마지막 그물이다.
 * 예상하지 못한 오류는 로그만 남기고 내용을 감춘다.
 */
@Catch()
export class HttpExceptionFilter implements ExceptionFilter {
  private readonly logger = new Logger('HttpException')

  catch(exception: unknown, host: ArgumentsHost) {
    const res = host.switchToHttp().getResponse<Response>()
    // 이미 응답(SSE 등)을 보내기 시작했으면 오류 본문을 덧붙일 수 없다. 연결만 닫는다
    if (res.headersSent) {
      this.logger.error(exception)
      res.end()
      return
    }
    const parserError = bodyParserError(exception)
    if (parserError) {
      res.status(parserError.status).json({ message: parserError.message })
      return
    }
    if (exception instanceof LedgerError) {
      res.status(LEDGER_STATUS[exception.kind]).json({ message: exception.message })
      return
    }
    if (exception instanceof HttpException) {
      const status = exception.getStatus()
      const body = exception.getResponse()
      const raw = typeof body === 'string' ? body : (body as { message?: unknown }).message
      let message = Array.isArray(raw) ? String(raw[0]) : typeof raw === 'string' ? raw : exception.message
      // 라우터가 만든 404('Cannot GET /api/…')는 한국어로
      if (status === 404 && message.startsWith('Cannot ')) message = '없는 주소예요.'
      res.status(status).json({ message })
      return
    }
    if (isUniqueViolation(exception)) {
      res.status(409).json({ message: '이미 있는 내용이에요.' })
      return
    }
    this.logger.error(exception)
    res.status(500).json({ message: '서버 오류가 났어요.' })
  }
}
