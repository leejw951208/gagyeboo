import { isExcluded, type CategoryMap } from './ledger.js'
import type { Transaction } from './types.js'

// 누구 몫(공용·진우·이서). 누가 적었는지(작성자)가 아니라 누구 몫으로 쓴 돈인지다.
// 이름표는 여기 한곳에 두고 화면·CSV·요청 검증·DB enum이 같이 쓴다. 사람을 바꿀 때는 이름표만 고친다.
// zod를 끌어오지 않는 곳에 두어 화면 번들이 가볍다

/** 고를 수 있는 몫. DB enum도 이 순서를 쓰므로 바꾸지 않는다 */
export const OWNERS = ['jinwoo', 'iseo', 'shared'] as const

export type Owner = (typeof OWNERS)[number]

/** 화면에 보이는 몫의 순서 */
export const OWNER_DISPLAY_ORDER: readonly Owner[] = ['shared', 'jinwoo', 'iseo']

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
 * 고정 지출의 기준: 공용 몫이고 지금 있는 반복 항목(ruleIds)의 회차인지. 몫이 없는 내역은 공용으로 본다.
 * 반복 항목이 지워져 연결만 남은 내역은 일반 내역이다(목록의 '자동' 표시와 같다). 진우·이서 몫 반복은 고정이 아니다.
 * 분배의 고정 줄(lineForEntry)과 통계의 고정 지출(fixedVariable)이 같이 쓴다. 합계 제외는 부르는 쪽이 먼저 거른다
 */
export function isSharedRecurring(
  entry: Pick<Transaction, 'owner' | 'recurringRuleId'>,
  ruleIds: ReadonlySet<string>,
): boolean {
  const owner = isOwner(entry.owner) ? entry.owner : DEFAULT_OWNER
  return owner === 'shared' && entry.recurringRuleId !== null && ruleIds.has(entry.recurringRuleId)
}

/**
 * 분배 줄. 한 달 분배는 늘 이 다섯 줄이고 화면에 보이는 순서이기도 하다.
 * 공용·진우·이서 줄은 그 몫의 지출을, 고정 줄은 공용 몫 반복 지출을, 저축·투자 줄은 합계 제외 분류의 지출을 센다
 * (allocation.ts의 lineForEntry)
 */
export const ALLOCATION_LINES = ['shared', 'jinwoo', 'iseo', 'fixed', 'saving'] as const satisfies readonly (
  | Owner
  | 'fixed'
  | 'saving'
)[]

export type AllocationLineKey = (typeof ALLOCATION_LINES)[number]

/** 분배 줄의 이름표. 공용·진우·이서는 몫 이름표 그대로다 */
export const ALLOCATION_LINE_LABELS: Readonly<Record<AllocationLineKey, string>> = {
  ...OWNER_LABELS,
  fixed: '고정비',
  saving: '저축·투자',
}

/** 분배가 다섯 줄(줄마다 한 번)이 아닐 때. 장부 코어와 요청 검증이 같은 문구를 쓴다 */
export const ALLOCATION_LINE_ERROR = '예산 줄을 확인하세요.'

/**
 * 몫별 지출 합계. 월 요약 지출(summarize)과 같은 규칙이다: 지출 중 합계 제외 분류는 뺀다.
 * 예정·휴지통 내역은 부르는 쪽이 빼고 넘긴다(월 요약과 같은 목록을 넘긴다). 몫이 없는 내역은 공용으로 센다
 */
export function expenseByOwner(
  txs: readonly Pick<Transaction, 'type' | 'categoryId' | 'excludeFromTotal' | 'amount' | 'owner'>[],
  categories: CategoryMap,
): Record<Owner, number> {
  const sums: Record<Owner, number> = { jinwoo: 0, iseo: 0, shared: 0 }
  for (const tx of txs) {
    if (tx.type !== 'expense' || isExcluded(tx, categories)) continue
    sums[isOwner(tx.owner) ? tx.owner : DEFAULT_OWNER] += tx.amount
  }
  return sums
}
