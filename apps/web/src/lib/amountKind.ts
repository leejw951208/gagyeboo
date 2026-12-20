import { isExcluded, type CategoryMap, type Transaction } from '@gagyeboo/shared/ledger'

/** 금액 색의 종류. 수입(파랑)·지출(빨강)·합계 제외 지출(회색, 저축·투자 등과 지출 1건 합계 제외). 목록과 달력이 같이 쓴다 */
export type AmountKind = 'income' | 'expense' | 'excluded'

export function amountKind(
  tx: Pick<Transaction, 'type' | 'categoryId' | 'excludeFromTotal'>,
  categories: CategoryMap,
): AmountKind {
  if (tx.type === 'income') return 'income'
  return isExcluded(tx, categories) ? 'excluded' : 'expense'
}
