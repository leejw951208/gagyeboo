import type { IsoDate } from '@gagyeboo/shared/ledger'

interface NoteInput {
  /** 이미 적은 내역을 반복으로 바꾸는 중(그 내역은 이미 기록돼 있다) */
  existing: boolean
  /** 첫 회차 날짜 */
  anchorDate: IsoDate
  today: IsoDate
  /** 저장하면 기록될 지난 회차 수(첫 회차 포함). 첫 날짜가 오늘 이후면 0 */
  pastCount: number
}

/** 기록 화면 반복 칸 아래 안내. 알릴 것이 없으면 null */
export function recurringNote({ existing, anchorDate, today, pastCount }: NoteInput): string | null {
  // 날짜가 오지 않은 반복 회차는 '예정'이라 합계에 들지 않는다. 일반 내역에서 바꾸면 합계에서 빠지므로 알린다
  if (anchorDate > today) return '날짜가 오기 전까지는 예정으로 보이고 합계에서 빠져요'
  if (existing) return pastCount >= 2 ? `지난 회차 ${pastCount - 1}건이 함께 기록돼요` : null
  return pastCount >= 2 ? `지난 회차를 포함해 ${pastCount}건이 바로 기록돼요` : null
}
