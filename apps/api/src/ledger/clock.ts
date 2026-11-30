import { todayKST, type IsoDate } from '@gagyeboo/shared/ledger'

/** 서버 시계. "오늘"은 Asia/Seoul 날짜다. 테스트는 CLOCK을 고정값으로 덮어쓴다 */
export interface Clock {
  /** 한국 시간 기준 오늘(YYYY-MM-DD) */
  today(): IsoDate
  /** 지금. 장부의 createdAt·updatedAt·deletedAt에 쓴다 */
  now(): Date
}

export const CLOCK = Symbol('CLOCK')

export const systemClock: Clock = {
  today: () => todayKST(new Date()),
  now: () => new Date(),
}
