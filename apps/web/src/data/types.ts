import type { IsoDate } from '../lib/date'

// docs/features.md 5장 데이터 모델 초안을 따른다.
// 서버(apps/api)가 생기면 이 타입은 packages/shared의 스키마로 옮긴다.

export type TransactionType = 'income' | 'expense'

export interface Category {
  id: string
  type: TransactionType
  name: string
  sortOrder: number
  hidden: boolean
  /** 켜져 있으면 기록은 남지만 지출 합계에서 빠진다 (저축, 카드대금 등) */
  excludeFromTotal: boolean
}

export interface TransactionInput {
  type: TransactionType
  /** 원 단위 양의 정수 */
  amount: number
  date: IsoDate
  categoryId: string
  /** 결제수단 라벨. 잔액은 관리하지 않는다 */
  paymentMethod: string | null
  memo: string | null
}

export interface Transaction extends TransactionInput {
  id: string
  createdAt: string
  updatedAt: string
  /** 휴지통. 값이 있으면 목록과 합계에서 빠진다 */
  deletedAt: string | null
}
