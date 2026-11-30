import { isOccurrence, patternOf, type IsoDate, type RecurringRule } from '@gagyeboo/shared/ledger'

/**
 * 반복이 끝난 뒤로 남은 회차인지. '이 내역만'으로 날짜를 앞당겨 이미 기록해 둔 회차는
 * 반복 끝내기·반복 끄기 뒤에도 남는데, 그 회차 날짜는 반복 기간 밖이라
 * '그 회차부터 지우기'·'이후 모두'를 쓸 수 없다. 그런 내역은 그 내역만 지운다.
 */
export function isOutsideSeries(rule: RecurringRule, occurrenceDate: IsoDate): boolean {
  return !isOccurrence(patternOf(rule), occurrenceDate)
}
