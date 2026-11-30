import { Controller, Get, Res } from '@nestjs/common'
import type { Response } from 'express'
import { EventsService } from './events.service.js'

/** 다른 기기가 장부를 바꾸면 알려 주는 SSE 통로 */
@Controller('events')
export class EventsController {
  constructor(private readonly events: EventsService) {}

  // @Res()를 쓰면 응답은 직접 다룬다(Nest가 본문을 보내지 않는다)
  @Get()
  stream(@Res() res: Response) {
    this.events.connect(res)
  }
}
