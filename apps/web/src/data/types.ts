import type { IsoDate } from '../lib/date'

// docs/features.md 5장 데이터 모델 초안을 따른다.
// 서버(apps/api)가 생기면 이 타입은 packages/shared의 스키마로 옮긴다.

export type TransactionType = 'income' | 'expense'

/** 반복 주기. 매주는 두지 않는다 (docs/features.md 3장) */
export type Frequency = 'monthly' | 'yearly'

export interface Category {
  id: string
  type: TransactionType
  name: string
  sortOrder: number
  hidden: boolean
  /** 켜져 있으면 기록은 남지만 지출 합계에서 빠진다 (저축, 카드대금 등) */
  excludeFromTotal: boolean
}

/** 새 분류. 수입 분류의 excludeFromTotal은 항상 false로 저장된다 */
export interface NewCategoryInput {
  type: TransactionType
  name: string
  excludeFromTotal?: boolean
}

/** 분류에서 고칠 수 있는 것. 유형과 순서는 바꾸지 않는다 */
export type CategoryPatch = Partial<Pick<Category, 'name' | 'hidden' | 'excludeFromTotal'>>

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
