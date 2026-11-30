import { type CallHandler, type ExecutionContext, Injectable, type NestInterceptor } from '@nestjs/common'
import type { Request } from 'express'
import { tap } from 'rxjs'
import { EventsService } from './events.service.js'

const WRITE_METHODS = new Set(['POST', 'PATCH', 'PUT', 'DELETE'])

/** 장부를 바꾸는 요청이 성공하면(예외 없이 끝나면) 연결된 기기에 변경을 알린다 */
@Injectable()
export class ChangesInterceptor implements NestInterceptor {
  constructor(private readonly events: EventsService) {}

  intercept(context: ExecutionContext, next: CallHandler) {
    const { method } = context.switchToHttp().getRequest<Request>()
    if (!WRITE_METHODS.has(method)) return next.handle()
    // 핸들러가 끝났다는 건 장부 트랜잭션이 이미 커밋됐다는 뜻이다
    return next.handle().pipe(tap({ complete: () => this.events.changed() }))
  }
}
