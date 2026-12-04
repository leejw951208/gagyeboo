import { todayKST, type IsoDate, type MonthAlert } from '@gagyeboo/shared/ledger'
import type { StorageLike } from '../data/localLedger'

// 앱 안 알림의 읽음. 기기마다 마지막으로 알림을 연 시각을 브라우저 저장소(localStorage)에 두고,
// 그보다 늦은 알림을 새 알림으로 센다. 서버에는 두지 않는다(로그인이 없어 누가 읽었는지 구분할 수 없다).
// iOS 홈 화면 앱과 사파리는 저장소가 따로라 읽음도 따로 센다

/** 이 기기에서 마지막으로 알림을 연 시각(ISO)을 두는 키 */
export const ALERTS_SEEN_KEY = 'gagyeboo:alerts-seen'

type Timed = Pick<MonthAlert, 'at'>

/**
 * 마지막으로 알림을 연 시각(밀리초). 처음 쓰는 기기이거나, 값이 깨졌거나,
 * 저장소가 없거나 막혔으면 null(이번 달 알림이 모두 새것)
 */
export function readSeenAt(storage: StorageLike | null): number | null {
  if (!storage) return null
  try {
    const raw = storage.getItem(ALERTS_SEEN_KEY)
    if (raw === null) return null
    const at = Date.parse(raw)
    return Number.isNaN(at) ? null : at
  } catch {
    return null
  }
}

/** 연 시각을 적어 둔다. 적지 못해도(저장소가 막힘·가득 참) 오류를 내지 않는다. 그동안은 화면 상태로 읽음이 남는다 */
export function writeSeenAt(storage: StorageLike | null, at: number): void {
  if (!storage) return
  try {
    storage.setItem(ALERTS_SEEN_KEY, new Date(at).toISOString())
  } catch {
    // 위 설명대로 그냥 둔다
  }
}

/** 연 시각보다 늦은 알림이 새것이다. 연 적이 없으면 모두 새것 */
export function isNewAlert(alert: Timed, seenAt: number | null): boolean {
  return seenAt === null || Date.parse(alert.at) > seenAt
}

export function newAlertCount(alerts: readonly Timed[], seenAt: number | null): number {
  return alerts.filter((a) => isNewAlert(a, seenAt)).length
}

/**
 * 알림을 열 때 적을 시각: 지금. 알림 시각은 서버 시계라, 기기 시계가 늦어 지금보다 늦은 알림이
 * 보이면 그중 가장 늦은 시각으로 적어 지금 보인 알림은 모두 읽음이 되게 한다
 */
export function seenAtOnOpen(alerts: readonly Timed[], now: number): number {
  return alerts.reduce((latest, a) => Math.max(latest, Date.parse(a.at)), now)
}

const KST_TIME = new Intl.DateTimeFormat('en-US', {
  timeZone: 'Asia/Seoul',
  hour: '2-digit',
  minute: '2-digit',
  hourCycle: 'h23',
})

/** 알림 시각(한국 시간): '오늘 09:12', 다른 날은 '12월 3일 00:00', 올해가 아니면 '2025년 12월 31일 23:50' */
export function alertTimeLabel(at: string, today: IsoDate): string {
  const when = new Date(at)
  const parts = KST_TIME.formatToParts(when)
  const get = (type: Intl.DateTimeFormatPartTypes) => parts.find((p) => p.type === type)?.value ?? ''
  const time = `${get('hour')}:${get('minute')}`
  const date = todayKST(when)
  if (date === today) return `오늘 ${time}`
  const [y, m, d] = date.split('-').map(Number)
  const day = `${m}월 ${d}일 ${time}`
  return date.slice(0, 4) === today.slice(0, 4) ? day : `${y}년 ${day}`
}
