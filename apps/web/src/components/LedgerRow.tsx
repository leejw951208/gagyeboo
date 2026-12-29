import { dayLabel, formatNumber, type CategoryMap, type MonthEntry } from '@gagyeboo/shared/ledger'
import { amountKind } from '../lib/amountKind'
import { entryNote } from '../lib/ledgerRows'
import { isPendingEntry } from '../lib/pending'
import { isPickable } from '../lib/picking'
import { CategoryBadge } from './CategoryBadge'
import { EntryTags } from './EntryTags'

const WEEKDAYS = ['일', '월', '화', '수', '목', '금', '토']

interface Props {
  /** 예정이면 흐리게, 보내기 전 내역(보낼 줄)이면 '보내기 전' 표시로 보인다 */
  entry: MonthEntry
  categories: CategoryMap
  /** 지금 있는 반복 항목 id */
  ruleIds: ReadonlySet<string>
  onSelect: (entry: MonthEntry) => void
  /** 그날의 몇 번째 줄인지(0부터)와 그날 줄 수. 날짜는 첫 줄에만 적는다 */
  index: number
  count: number
  /** 그날 지출 합계. 적지 않는 날이면 null. 넓은 화면은 둘째 줄 날짜 칸, 좁은 화면은 마지막 줄 금액 아래 */
  dayTotal: number | null
  /** 여러 건 지우기로 고르는 중이면 이 줄을 골랐는지. undefined면 고르는 중이 아니다 */
  picked?: boolean
  onTogglePick?: (entry: MonthEntry) => void
}

/** 장부 한 줄: 날짜·도장·적요와 표시·금액. 수입·지출 칸은 넓은 화면에서만 나뉜다(styles.css) */
export function LedgerRow({
  entry: tx,
  categories,
  ruleIds,
  onSelect,
  index,
  count,
  dayTotal,
  picked,
  onTogglePick,
}: Props) {
  const category = categories.get(tx.categoryId)
  const name = category?.name ?? '카테고리 없음'
  const kind = amountKind(tx, categories)
  const pending = isPendingEntry(tx)
  const weekday = new Date(`${tx.date}T00:00:00Z`).getUTCDay()
  const last = index === count - 1
  const className = `ledger-row${tx.planned ? ' ledger-planned' : ''}${pending ? ' ledger-pending' : ''}`
  const content = (
    <>
      <span className="ledger-date">
        <span className="sr-only">{dayLabel(tx.date)} </span>
        {index === 0 && (
          <span aria-hidden="true">
            <strong>
              {Number(tx.date.slice(8))}
              <span className="wide-only">일</span>
            </strong>{' '}
            <span className="ledger-weekday" data-weekday={weekday}>
              {WEEKDAYS[weekday]}
            </span>
          </span>
        )}
        {index === 1 && dayTotal !== null && (
          <span className="ledger-day-total wide-only">계 {formatNumber(dayTotal)}</span>
        )}
      </span>
      <CategoryBadge category={category} size="sm" />
      <span className="ledger-note">
        <span className="sr-only">{name} </span>
        <span>{entryNote(tx, name)}</span>
        <EntryTags entry={tx} categories={categories} ruleIds={ruleIds} />
      </span>
      <span className="ledger-amount amount" data-kind={kind}>
        <span className="sr-only">
          {tx.planned ? '예정 ' : ''}
          {pending ? '보내기 전 ' : ''}
          {kind === 'income' ? '수입' : '지출'}{' '}
        </span>
        {kind === 'income' && (
          <span className="narrow-only" aria-hidden="true">
            +
          </span>
        )}
        {formatNumber(tx.amount)}
        {last && dayTotal !== null && (
          <span className="ledger-day-total narrow-only">계 {formatNumber(dayTotal)}</span>
        )}
      </span>
    </>
  )
  return (
    <li data-last={last}>
      {picked === undefined ? (
        <button type="button" className={className} onClick={() => onSelect(tx)}>
          {content}
        </button>
      ) : (
        <label className={`${className} ledger-pick`} data-picked={picked}>
          <input
            type="checkbox"
            className="ledger-check"
            checked={picked}
            disabled={!isPickable(tx)}
            onChange={() => onTogglePick?.(tx)}
          />
          {content}
        </label>
      )}
    </li>
  )
}
