import {
  OWNERS,
  OWNER_LABELS,
  expenseByOwner,
  summarize,
  type CategoryMap,
  type Owner,
  type Transaction,
} from '@gagyeboo/shared/ledger'

export interface OwnerTotal {
  owner: Owner
  /** 진우 · 이서 · 공용 */
  label: string
  /** 그달 지출(원) */
  amount: number
}

/**
 * 왼쪽 월 요약 아래의 사람별 지출(진우 · 이서 · 공용 순서, 0원인 몫도 준다).
 * 월 요약 지출과 같은 내역(예정·휴지통을 뺀 그달 내역)을 받아 같은 규칙(합계 제외 분류는 뺌)으로 센다.
 * 그달 지출이 없으면 null(보이지 않는다)
 */
export function ownerTotals(txs: readonly Transaction[], categories: CategoryMap): OwnerTotal[] | null {
  if (summarize(txs, categories).expense === 0) return null
  const byOwner = expenseByOwner(txs, categories)
  return OWNERS.map((owner) => ({ owner, label: OWNER_LABELS[owner], amount: byOwner[owner] }))
}
