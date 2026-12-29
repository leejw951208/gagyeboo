import {
  DEFAULT_OWNER,
  isExcluded,
  ownerLabel,
  type CategoryMap,
  type Person,
  type Transaction,
} from '@gagyeboo/shared/ledger'

const BOM = '﻿'
const HEADER = ['날짜', '구분', '카테고리', '금액', '사람', '결제수단', '가맹점', '메모', '지출 합계에 넣지 않음']

/** 엑셀이 수식으로 읽지 않게 하고, 쉼표·따옴표·줄바꿈을 감싼다 */
function cell(value: string | number): string {
  if (typeof value === 'number') return String(value)
  const safe = /^[=+\-@\t\r]/.test(value) ? `'${value}` : value
  return /[",\r\n]/.test(safe) ? `"${safe.replaceAll('"', '""')}"` : safe
}

/** UTF-8 BOM을 붙여 엑셀에서 한글이 깨지지 않게 한다 */
export function transactionsToCsv(
  txs: readonly Transaction[],
  categories: CategoryMap,
  people: readonly Person[],
): string {
  const rows = [...txs]
    .sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0))
    .map((tx) => {
      const category = categories.get(tx.categoryId)
      return [
        tx.date,
        tx.type === 'income' ? '수입' : '지출',
        category?.name ?? '카테고리 없음',
        tx.amount,
        ownerLabel(tx.owner ?? DEFAULT_OWNER, people),
        tx.paymentMethod ?? '',
        tx.merchant ?? '',
        tx.memo ?? '',
        // 분류가 합계 제외이거나 그 지출만 합계 제외
        isExcluded(tx, categories) ? '예' : '',
      ]
    })
  return BOM + [HEADER, ...rows].map((row) => row.map(cell).join(',')).join('\r\n') + '\r\n'
}
