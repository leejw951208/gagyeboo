import { isValidIsoDate, type Category, type IsoDate, type TransactionType } from '@gagyeboo/shared/ledger'

interface EntryInputDraft {
  amount: number | null
  /** 분류를 골랐거나 이름을 입력했는지 */
  hasCategory: boolean
  date: IsoDate
}

export interface EntryInputError {
  field: 'amount' | 'category' | 'date'
  message: string
}

/** 기록 화면에서 저장 전에 빠진 것을 찾는다. 금액 → 분류 → 날짜 순서 */
export function entryInputError({ amount, hasCategory, date }: EntryInputDraft): EntryInputError | null {
  if (amount === null || amount <= 0) return { field: 'amount', message: '금액을 입력하세요.' }
  if (!hasCategory) return { field: 'category', message: '카테고리를 고르세요.' }
  if (!isValidIsoDate(date)) return { field: 'date', message: '날짜를 확인하세요.' }
  return null
}

/**
 * 저장할 지출 1건 합계 제외 값. 지출이고 체크했을 때만 켠다.
 * 고른 분류가 이미 합계 제외면(체크가 켜진 채 잠겨 보인다) 끈 채로 저장해, 나중에 분류의 합계 제외를 끄면 합계에 다시 들어간다
 */
export function entryExclude(
  type: TransactionType,
  checked: boolean,
  category: Pick<Category, 'excludeFromTotal'> | undefined,
): boolean {
  return type === 'expense' && checked && category?.excludeFromTotal !== true
}
