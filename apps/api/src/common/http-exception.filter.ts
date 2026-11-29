import {
  type ArgumentsHost,
  Catch,
  type ExceptionFilter,
  HttpException,
  Logger,
} from '@nestjs/common'
import type { Response } from 'express'

/**
 * 오류 응답을 `{ message }` 하나로 맞춘다. 화면은 message를 그대로 보여 준다.
 * 예상하지 못한 오류는 로그만 남기고 내용을 감춘다.
 */
@Catch()
export class HttpExceptionFilter implements ExceptionFilter {
  private readonly logger = new Logger('HttpException')

  catch(exception: unknown, host: ArgumentsHost) {
    const res = host.switchToHttp().getResponse<Response>()
    if (exception instanceof HttpException) {
      const body = exception.getResponse()
      const raw = typeof body === 'string' ? body : (body as { message?: unknown }).message
      const message = Array.isArray(raw) ? String(raw[0]) : typeof raw === 'string' ? raw : exception.message
      res.status(exception.getStatus()).json({ message })
      return
    }
    this.logger.error(exception)
    res.status(500).json({ message: '서버 오류가 났어요.' })
  }
}
