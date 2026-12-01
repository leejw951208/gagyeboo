import { isValidIsoDate, monthEndOf, type IsoDate } from '@gagyeboo/shared/ledger'

/**
 * 기록 화면에서 실제로 쓸 날짜. 반복을 켜고 '매월 말일'을 고른 동안에만 고른 날짜의 그달 말일이다.
 * 고른 날짜는 따로 남겨 두므로, 반복을 끄거나 다른 주기로 바꾸면 원래 날짜로 돌아온다
 */
export function recurringDate(
  picked: IsoDate,
  { recurring, monthEnd }: { recurring: boolean; monthEnd: boolean },
): IsoDate {
  return recurring && monthEnd && isValidIsoDate(picked) ? monthEndOf(picked) : picked
}
