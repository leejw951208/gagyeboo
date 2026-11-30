import { Module } from '@nestjs/common'
import { APP_INTERCEPTOR } from '@nestjs/core'
import { ChangesInterceptor } from './changes.interceptor.js'
import { EventsController } from './events.controller.js'
import { EventsService } from './events.service.js'

/** 변경 알림(SSE). 쓰기 요청이 성공하면 전 기기에 알리는 전역 인터셉터도 여기서 건다 */
@Module({
  controllers: [EventsController],
  providers: [EventsService, { provide: APP_INTERCEPTOR, useClass: ChangesInterceptor }],
  exports: [EventsService],
})
export class EventsModule {}
