import { isExcluded, type CategoryMap } from './ledger.js'
import type { Transaction } from './types.js'

// 누구 몫(진우·이서·공용). 누가 적었는지(작성자)가 아니라 누구 몫으로 쓴 돈인지다.
// 이름표는 여기 한곳에 두고 화면·CSV·요청 검증·DB enum이 같이 쓴다. 사람을 바꿀 때는 이름표만 고친다.
// zod를 끌어오지 않는 곳에 두어 화면 번들이 가볍다

/** 고를 수 있는 몫. 화면에 보이는 순서이기도 하다 */
export const OWNERS = ['jinwoo', 'iseo', 'shared'] as const

export type Owner = (typeof OWNERS)[number]

/** 몫의 이름표 */
export const OWNER_LABELS: Readonly<Record<Owner, string>> = {
  jinwoo: '진우',
  iseo: '이서',
  shared: '공용',
}

/** 고르지 않았을 때(새 내역에 빠졌을 때, 옛 기록·이미 있던 내역)의 몫 */
export const DEFAULT_OWNER: Owner = 'shared'

/** 목록 밖의 몫. 장부 코어와 요청 검증이 같은 문구를 쓴다 */
export const OWNER_ERROR = '누구 몫인지 고르세요.'

export function isOwner(value: unknown): value is Owner {
  return typeof value === 'string' && (OWNERS as readonly string[]).includes(value)
}

/**
 * 분배 항목에 고를 수 있는 몫. 공용은 고를 수 없다(공용 지출은 분류로 센다).
 * 화면에 보이는 순서이기도 하다(앞에 '없음')
 */
export const ALLOCATION_OWNERS = ['jinwoo', 'iseo'] as const satisfies readonly Owner[]

export type AllocationOwner = (typeof ALLOCATION_OWNERS)[number]

/** 분배 항목의 몫이 목록 밖일 때. 장부 코어와 요청 검증이 같은 문구를 쓴다 */
export const ALLOCATION_OWNER_ERROR = '누구 몫을 확인하세요.'

export function isAllocationOwner(value: unknown): value is AllocationOwner {
  return typeof value === 'string' && (ALLOCATION_OWNERS as readonly string[]).includes(value)
}

/**
 * 몫별 지출 합계. 월 요약 지출(summarize)과 같은 규칙이다: 지출 중 합계 제외 분류는 뺀다.
 * 예정·휴지통 내역은 부르는 쪽이 빼고 넘긴다(월 요약과 같은 목록을 넘긴다). 몫이 없는 내역은 공용으로 센다
 */
export function expenseByOwner(
  txs: readonly Pick<Transaction, 'type' | 'categoryId' | 'amount' | 'owner'>[],
  categories: CategoryMap,
): Record<Owner, number> {
  const sums: Record<Owner, number> = { jinwoo: 0, iseo: 0, shared: 0 }
  for (const tx of txs) {
    if (tx.type !== 'expense' || isExcluded(tx, categories)) continue
    sums[isOwner(tx.owner) ? tx.owner : DEFAULT_OWNER] += tx.amount
  }
  return sums
}
