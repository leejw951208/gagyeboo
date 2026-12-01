import { isValidIsoDate, type IsoDate } from '@gagyeboo/shared/ledger'

interface EntryInputDraft {
  amount: number | null
  categoryId: string | null
  date: IsoDate
}

export interface EntryInputError {
  field: 'amount' | 'category' | 'date'
  message: string
}

/** 기록 화면에서 저장 전에 빠진 것을 찾는다. 금액 → 분류 → 날짜 순서 */
export function entryInputError({ amount, categoryId, date }: EntryInputDraft): EntryInputError | null {
  if (amount === null || amount <= 0) return { field: 'amount', message: '금액을 입력하세요.' }
  if (categoryId === null) return { field: 'category', message: '분류를 고르세요.' }
  if (!isValidIsoDate(date)) return { field: 'date', message: '날짜를 확인하세요.' }
  return null
}
