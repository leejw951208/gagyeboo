import {
  SHARED_OWNER,
  expenseByOwner,
  ownerLabel,
  peopleInMonth,
  summarize,
  type CategoryMap,
  type Owner,
  type Person,
  type Transaction,
  type YearMonth,
} from '@gagyeboo/shared/ledger'

export interface OwnerTotal {
  owner: Owner
  /** 공용 또는 사람 이름 */
  label: string
  /** 그달 지출(원) */
  amount: number
}

/**
 * 왼쪽 월 요약 아래의 사람별 지출(공용, 사람 순서. 0원인 몫도 준다). 그 달 전에 뺀 사람은 지출이 있을 때만 준다.
 * 월 요약 지출과 같은 내역(예정·휴지통을 뺀 그달 내역)을 받아 같은 규칙(합계 제외 분류는 뺌)으로 센다.
 * 그달 지출이 없으면 null(보이지 않는다)
 */
export function ownerTotals(
  txs: readonly Transaction[],
  categories: CategoryMap,
  people: readonly Person[],
  month: YearMonth,
): OwnerTotal[] | null {
  if (summarize(txs, categories).expense === 0) return null
  const byOwner = expenseByOwner(txs, categories)
  const owners = new Set([SHARED_OWNER, ...peopleInMonth(people, month).map((p) => p.id), ...byOwner.keys()])
  return [...owners].map((owner) => ({
    owner,
    label: ownerLabel(owner, people),
    amount: byOwner.get(owner) ?? 0,
  }))
}
