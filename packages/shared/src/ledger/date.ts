// 거래일은 시간 없는 날짜(YYYY-MM-DD)이고 한국 시간 기준이다.
// 한 달은 1일부터 말일까지로 고정한다.

/** 'YYYY-MM-DD' */
export type IsoDate = string
/** 'YYYY-MM' */
export type YearMonth = string

const KST_PARTS = new Intl.DateTimeFormat('en-US', {
  timeZone: 'Asia/Seoul',
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
})

const WEEKDAYS = ['일', '월', '화', '수', '목', '금', '토']

const pad2 = (n: number) => String(n).padStart(2, '0')

/** 한국 시간 기준 오늘 날짜 */
export function todayKST(now: Date = new Date()): IsoDate {
  const parts = KST_PARTS.formatToParts(now)
  const get = (type: Intl.DateTimeFormatPartTypes) =>
    parts.find((p) => p.type === type)?.value ?? ''
  return `${get('year')}-${get('month')}-${get('day')}`
}

export function isValidIsoDate(value: string): boolean {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value)
  if (!m) return false
  const [y, mo, d] = [Number(m[1]), Number(m[2]), Number(m[3])]
  const date = new Date(Date.UTC(y, mo - 1, d))
  return (
    date.getUTCFullYear() === y && date.getUTCMonth() === mo - 1 && date.getUTCDate() === d
  )
}

/** 'YYYY-MM'이고 1~12월인지 */
export function isValidYearMonth(value: string): boolean {
  return /^\d{4}-(0[1-9]|1[0-2])$/.test(value)
}

export function monthOf(date: IsoDate): YearMonth {
  return date.slice(0, 7)
}

export function isInMonth(date: IsoDate, month: YearMonth): boolean {
  return monthOf(date) === month
}

export function addMonths(month: YearMonth, delta: number): YearMonth {
  const [y, m] = month.split('-').map(Number)
  const index = y * 12 + (m - 1) + delta
  return `${Math.floor(index / 12)}-${pad2((index % 12) + 1)}`
}

/** 날짜에 날 수를 더한다(빼려면 음수). 달·해를 넘긴다 */
export function addDays(date: IsoDate, days: number): IsoDate {
  const [y, m, d] = date.split('-').map(Number)
  return new Date(Date.UTC(y, m - 1, d + days)).toISOString().slice(0, 10)
}

/** '2026-11' → '2026년 11월' */
export function monthLabel(month: YearMonth): string {
  const [y, m] = month.split('-').map(Number)
  return `${y}년 ${m}월`
}

/** '2026-11-28' → '28일 토요일' */
export function dayLabel(date: IsoDate): string {
  const [y, m, d] = date.split('-').map(Number)
  const weekday = WEEKDAYS[new Date(Date.UTC(y, m - 1, d)).getUTCDay()]
  return `${d}일 ${weekday}요일`
}

/** 그달의 날짜 수. month는 1~12 */
export function daysInMonth(year: number, month: number): number {
  return new Date(Date.UTC(year, month, 0)).getUTCDate()
}

/** 그달의 말일 */
export function monthEndOf(date: IsoDate): IsoDate {
  const [y, m] = date.split('-').map(Number)
  return `${date.slice(0, 7)}-${pad2(daysInMonth(y, m))}`
}

/** 1년 전 같은 날. 2월 29일은 전년 2월 28일 */
export function oneYearBefore(date: IsoDate): IsoDate {
  const [y, m, d] = date.split('-').map(Number)
  return `${y - 1}-${pad2(m)}-${pad2(Math.min(d, daysInMonth(y - 1, m)))}`
}

const DAY_MS = 86_400_000
const KST_OFFSET_MS = 9 * 60 * 60 * 1000

/** 한국 시간 다음 자정까지 남은 밀리초. 한국은 서머타임이 없어 UTC+9로 고정이다 */
export function msUntilNextKstMidnight(now: Date = new Date()): number {
  return DAY_MS - ((now.getTime() + KST_OFFSET_MS) % DAY_MS)
}

/** 그 날짜의 한국 시간 0시(밀리초 시각). 위와 같이 UTC+9로 고정해 계산한다 */
export function kstStartOfDay(date: IsoDate): number {
  const [y, m, d] = date.split('-').map(Number)
  return Date.UTC(y, m - 1, d) - KST_OFFSET_MS
}

/** 달력 칸: 일요일 시작, 주마다 7칸. 그달이 아닌 칸은 null */
export function calendarWeeks(month: YearMonth): (IsoDate | null)[][] {
  const [y, m] = month.split('-').map(Number)
  const firstWeekday = new Date(Date.UTC(y, m - 1, 1)).getUTCDay()
  const cells: (IsoDate | null)[] = Array.from({ length: firstWeekday }, () => null)
  for (let d = 1; d <= daysInMonth(y, m); d++) cells.push(`${month}-${pad2(d)}`)
  while (cells.length % 7 !== 0) cells.push(null)
  const weeks: (IsoDate | null)[][] = []
  for (let i = 0; i < cells.length; i += 7) weeks.push(cells.slice(i, i + 7))
  return weeks
}
