import type { Frequency } from './types.js'
import {
  addMonths,
  daysInMonth,
  monthLabel,
  monthOf,
  oneYearBefore,
  type IsoDate,
  type YearMonth,
} from './date.js'

// 반복 회차 계산. 화면·저장소와 무관한 순수 함수만 둔다.
// 회차는 항상 기준일(anchorDate)에서 몇 번째(k)인지로 계산한다.
// 앞 회차에 한 달을 더하는 식으로 세면 31일 → 2월 28일 뒤로 28일에 계속 기록되는 일이 생긴다.

export interface RecurrencePattern {
  frequency: Frequency
  /** 첫 회차이자 기준. 매월은 '일', 매년은 '월·일'을 쓴다 */
  anchorDate: IsoDate
  /** 이 달까지의 회차만 있다. null이면 계속 */
  endMonth: YearMonth | null
  /** 매월 말일(매월에서만). 켜면 기준일의 '일' 대신 그달 말일에 기록한다 */
  monthEnd?: boolean
}

const pad2 = (n: number) => String(n).padStart(2, '0')
const parts = (date: IsoDate) => date.split('-').map(Number) as [number, number, number]
const monthIndex = (ym: YearMonth) => {
  const [y, m] = ym.split('-').map(Number)
  return y * 12 + (m - 1)
}

/** 그 달(매년은 그해)에 해당하는 회차 번호. 기준보다 앞이면 음수가 될 수 있다 */
function indexFor(p: RecurrencePattern, month: YearMonth): number {
  const diff = monthIndex(month) - monthIndex(monthOf(p.anchorDate))
  return p.frequency === 'monthly' ? diff : Math.floor(diff / 12)
}

const withinEnd = (p: RecurrencePattern, date: IsoDate) =>
  p.endMonth === null || monthOf(date) <= p.endMonth

/** k번째 회차(0이 첫 회차). 종료는 보지 않는다. 그달에 없는 날은 말일로, 매월 말일이면 늘 말일로 */
export function occurrenceAt(p: RecurrencePattern, k: number): IsoDate {
  const [y, m, d] = parts(p.anchorDate)
  const month = p.frequency === 'monthly' ? addMonths(`${y}-${pad2(m)}`, k) : `${y + k}-${pad2(m)}`
  const [yy, mm] = month.split('-').map(Number)
  const last = daysInMonth(yy, mm)
  return `${month}-${pad2(isMonthEnd(p) ? last : Math.min(d, last))}`
}

/** 매월 말일 반복인지(매년에는 쓰지 않는다) */
export const isMonthEnd = (p: RecurrencePattern) => p.frequency === 'monthly' && p.monthEnd === true

/** from~to(양 끝 포함) 사이의 회차. 첫 회차 이후, 종료 이내, 오름차순 */
export function occurrencesBetween(p: RecurrencePattern, from: IsoDate, to: IsoDate): IsoDate[] {
  const result: IsoDate[] = []
  if (to < from) return result
  for (let k = Math.max(0, indexFor(p, monthOf(from))); ; k++) {
    const date = occurrenceAt(p, k)
    if (date > to || !withinEnd(p, date)) break
    if (date >= from) result.push(date)
  }
  return result
}

/** date보다 뒤인 첫 회차. 없으면(종료) null */
export function firstOccurrenceAfter(p: RecurrencePattern, date: IsoDate): IsoDate | null {
  for (let k = Math.max(0, indexFor(p, monthOf(date))); ; k++) {
    const next = occurrenceAt(p, k)
    if (!withinEnd(p, next)) return null
    if (next > date) return next
  }
}

export function isOccurrence(p: RecurrencePattern, date: IsoDate): boolean {
  if (date < p.anchorDate || !withinEnd(p, date)) return false
  return occurrenceAt(p, indexFor(p, monthOf(date))) === date
}

/** 그 회차부터 끝낼 때의 종료 달(직전 기간). 첫 회차면 null(반복 항목을 통째로 지운다) */
export function endMonthBefore(p: RecurrencePattern, occurrence: IsoDate): YearMonth | null {
  if (occurrence === p.anchorDate) return null
  if (p.frequency === 'monthly') return addMonths(monthOf(occurrence), -1)
  const [, anchorMonth] = parts(p.anchorDate)
  return `${parts(occurrence)[0] - 1}-${pad2(anchorMonth)}`
}

/** '2027년 1월'(매월) / '2027년'(매년) */
export function periodLabel(frequency: Frequency, month: YearMonth): string {
  return frequency === 'monthly' ? monthLabel(month) : `${Number(month.slice(0, 4))}년`
}

/** '매월 25일' / '매년 6월 30일' */
export function scheduleLabel(p: RecurrencePattern): string {
  const [, m, d] = parts(p.anchorDate)
  if (isMonthEnd(p)) return '매월 말일'
  return p.frequency === 'monthly' ? `매월 ${d}일` : `매년 ${m}월 ${d}일`
}

/** '2027년 3월까지' / '2030년까지'. 계속이면 null */
export function endLabel(p: RecurrencePattern): string | null {
  return p.endMonth === null ? null : `${periodLabel(p.frequency, p.endMonth)}까지`
}

/** '2026년 10월 ~ 2026년 11월'. 시작과 끝이 같은 기간이면 하나만('2026년') */
export function periodRangeLabel(frequency: Frequency, start: YearMonth, end: YearMonth): string {
  const from = periodLabel(frequency, start)
  const to = periodLabel(frequency, end)
  return from === to ? from : `${from} ~ ${to}`
}

/**
 * 첫 회차 날짜는 1년 전까지만 고를 수 있다. 연도를 잘못 쳐서 지난 회차가 한꺼번에
 * 수십 건 생기는 일을 막는다. 기록 화면의 안내와 저장소 검증이 같은 문구를 쓴다.
 */
export function firstDateError(anchorDate: IsoDate, today: IsoDate): string | null {
  return anchorDate < oneYearBefore(today) ? '첫 날짜는 1년 전까지 고를 수 있어요.' : null
}
