import { isInMonth, type YearMonth } from './date.js'
import type { Category, Transaction } from './types.js'

// 분류별 월 한도. 매달 같은 한도를 분류 하나에 둔다(지출 분류만).
// 그 달 그 분류의 기록된 지출(예정 반복 제외)을 한도와 견준다.
// 분류별 지출 화면과 앱 안 알림이 같은 계산을 쓴다.

/** 한도 금액이 틀렸을 때. 분류 고치기 검증(../categories.ts)과 장부 코어가 같은 문구를 쓴다 */
export const CATEGORY_LIMIT_ERROR = '한도는 1원 이상 정수로 입력하세요.'
/** 수입 분류에 한도를 두려 할 때 */
export const INCOME_LIMIT_ERROR = '수입 카테고리에는 한도를 둘 수 없어요.'

export interface LimitStatus {
  /** 월 한도(원) */
  limit: number
  /** 그 달 기록된 지출(원) */
  spent: number
  /** 남은 금액(한도 − 지출). 넘었으면 0 */
  left: number
  /** 넘은 금액(지출 − 한도). 넘지 않았으면 0 */
  over: number
  /** 지출 ÷ 한도. 넘으면 1보다 크다 */
  ratio: number
  /** 한도의 80% 이상 썼는지(넘은 경우 포함) */
  nearLimit: boolean
  /** 한도를 넘었는지(지출 > 한도). 딱 한도만큼은 넘은 게 아니다 */
  exceeded: boolean
}

/** 한도와 그 달 지출로 한도 상태를 낸다. 금액은 원 단위 정수라 80%는 정수 곱으로 견준다 */
export function limitStatus(limit: number, spent: number): LimitStatus {
  return {
    limit,
    spent,
    left: Math.max(limit - spent, 0),
    over: Math.max(spent - limit, 0),
    ratio: spent / limit,
    nearLimit: spent * 5 >= limit * 4,
    exceeded: spent > limit,
  }
}

export interface CategoryLimitStatus extends LimitStatus {
  categoryId: string
}

/**
 * 그 달 분류별 한도 상태. 한도가 있는 지출 분류만, 분류 순서대로 준다(지출이 없어도 나온다).
 * 지출은 그 달 기록된 지출만 센다: 예정 반복(planned)·휴지통·수입·다른 달 내역은 뺀다.
 * 지출 합계에서 뺀 분류(저축 등)도 그 분류의 한도로 센다. 지출 1건 합계 제외 내역은 세지 않는다.
 */
export function monthLimitStatuses(
  categories: readonly Category[],
  entries: readonly (Transaction & { planned?: boolean })[],
  month: YearMonth,
): CategoryLimitStatus[] {
  const spent = new Map<string, number>()
  for (const e of entries) {
    if (e.type !== 'expense' || e.planned || e.excludeFromTotal || e.deletedAt !== null || !isInMonth(e.date, month)) {
      continue
    }
    spent.set(e.categoryId, (spent.get(e.categoryId) ?? 0) + e.amount)
  }
  return categories
    .filter((c): c is Category & { monthlyLimit: number } => c.type === 'expense' && c.monthlyLimit !== null)
    .sort((a, b) => a.sortOrder - b.sortOrder)
    .map((c) => ({ categoryId: c.id, ...limitStatus(c.monthlyLimit, spent.get(c.id) ?? 0) }))
}
