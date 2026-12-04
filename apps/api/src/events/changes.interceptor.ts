import { type CallHandler, type ExecutionContext, Injectable, type NestInterceptor } from '@nestjs/common'
import { Reflector } from '@nestjs/core'
import type { Request } from 'express'
import { tap } from 'rxjs'
import { EventsService } from './events.service.js'
import { READ_ONLY } from './read-only.decorator.js'

const WRITE_METHODS = new Set(['POST', 'PATCH', 'PUT', 'DELETE'])

/**
 * 장부를 바꾸는 요청이 성공하면(예외 없이 끝나면) 연결된 기기에 변경을 알린다.
 * 읽기만 하는 POST(@ReadOnly)는 알리지 않는다
 */
@Injectable()
export class ChangesInterceptor implements NestInterceptor {
  constructor(
    private readonly events: EventsService,
    private readonly reflector: Reflector,
  ) {}

  intercept(context: ExecutionContext, next: CallHandler) {
    const { method } = context.switchToHttp().getRequest<Request>()
    if (!WRITE_METHODS.has(method)) return next.handle()
    const readOnly = this.reflector.getAllAndOverride<boolean | undefined>(READ_ONLY, [
      context.getHandler(),
      context.getClass(),
    ])
    if (readOnly) return next.handle()
    // 핸들러가 끝났다는 건 장부 트랜잭션이 이미 커밋됐다는 뜻이다
    return next.handle().pipe(tap({ complete: () => this.events.changed() }))
  }
}
