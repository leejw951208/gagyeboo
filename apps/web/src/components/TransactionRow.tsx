import { dayLabel, formatWon, type CategoryMap, type MonthEntry } from '@gagyeboo/shared/ledger'
import { amountKind } from '../lib/amountKind'
import { CategoryBadge } from './CategoryBadge'
import { EntryTags } from './EntryTags'

interface Props {
  /** 예정(planned, 날짜가 오늘보다 뒤)이면 흐리게 보인다 */
  entry: MonthEntry
  categories: CategoryMap
  /** 지금 있는 반복 항목 id */
  ruleIds: ReadonlySet<string>
  onSelect: (entry: MonthEntry) => void
}

/** 검색 결과 한 줄: 도장·카테고리 이름·표시, 아래에 날짜·가맹점·메모·결제수단, 오른쪽에 금액 */
export function TransactionRow({ entry: tx, categories, ruleIds, onSelect }: Props) {
  const category = categories.get(tx.categoryId)
  const kind = amountKind(tx, categories)
  const isIncome = kind === 'income'
  return (
    <li>
      <button
        type="button"
        className={`row${tx.planned ? ' row-planned' : ''}`}
        onClick={() => onSelect(tx)}
      >
        <CategoryBadge category={category} />
        <span className="row-main">
          <span className="row-category">{category?.name ?? '카테고리 없음'}</span>
          <EntryTags entry={tx} categories={categories} ruleIds={ruleIds} />
        </span>
        <span className="row-sub">
          <span>{dayLabel(tx.date)}</span>
          {tx.merchant && <span className="row-pay">{tx.merchant}</span>}
          {tx.memo && <span className="row-pay">{tx.memo}</span>}
          {tx.paymentMethod && <span className="row-pay">{tx.paymentMethod}</span>}
        </span>
        <span className="row-amount amount" data-kind={kind}>
          <span className="sr-only">
            {tx.planned ? '예정 ' : ''}
            {isIncome ? '수입' : '지출'}{' '}
          </span>
          {isIncome ? '+' : ''}
          {formatWon(tx.amount)}
        </span>
      </button>
    </li>
  )
}
