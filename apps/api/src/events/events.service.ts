import { Injectable, type OnModuleDestroy } from '@nestjs/common'
import type { Response } from 'express'

/** 연결이 살아 있는지 확인하는 신호를 보내는 간격(ms). 와이파이 공유기가 조용한 연결을 끊지 않게 한다 */
const PING_INTERVAL_MS = 30_000

/** 변경 이벤트. 무엇이 바뀌었는지는 담지 않고, 화면이 다시 불러온다 */
const CHANGED_EVENT = 'data: {"type":"changed"}\n\n'

/** SSE 연결을 모아 두고 변경을 모두에게 알린다 */
@Injectable()
export class EventsService implements OnModuleDestroy {
  private readonly clients = new Map<Response, NodeJS.Timeout>()

  /** 연결을 받아들인다. 끊기면 타이머와 목록에서 치운다 */
  connect(res: Response) {
    res.status(200).set({
      'Content-Type': 'text/event-stream; charset=utf-8',
      'Cache-Control': 'no-cache, no-transform',
      Connection: 'keep-alive',
      // 프록시가 응답을 모아 두지 않게
      'X-Accel-Buffering': 'no',
    })
    res.flushHeaders()
    res.write(': connected\n\n')
    const timer = setInterval(() => res.write(': ping\n\n'), PING_INTERVAL_MS)
    this.clients.set(res, timer)
    res.on('close', () => this.drop(res))
  }

  /** 장부가 바뀌었다고 연결된 모든 기기에 알린다 */
  changed() {
    for (const res of this.clients.keys()) res.write(CHANGED_EVENT)
  }

  /** 앱이 꺼질 때 열려 있는 연결을 닫는다(안 그러면 서버가 닫히지 않는다) */
  onModuleDestroy() {
    for (const res of this.clients.keys()) {
      this.drop(res)
      res.end()
    }
  }

  private drop(res: Response) {
    const timer = this.clients.get(res)
    if (timer) clearInterval(timer)
    this.clients.delete(res)
  }
}
