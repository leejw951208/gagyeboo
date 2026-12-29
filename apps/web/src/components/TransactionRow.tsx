import { dayLabel, formatWon, type CategoryMap, type MonthEntry } from '@gagyeboo/shared/ledger'
import { amountKind } from '../lib/amountKind'
import { fromLiveRule } from '../lib/occurrence'
import { isPendingEntry } from '../lib/pending'
import { isPickable } from '../lib/picking'
import { CategoryBadge } from './CategoryBadge'
import { OwnerTag } from './OwnerTag'

interface Props {
  /** 예정(planned, 날짜가 오늘보다 뒤)이면 흐리게, 보내기 전 내역(보낼 줄)이면 '보내기 전' 표시로 보인다 */
  entry: MonthEntry
  categories: CategoryMap
  /** 지금 있는 반복 항목 id. 반복 항목이 지워져 연결만 남은 내역에는 '자동' 표시를 하지 않는다 */
  ruleIds: ReadonlySet<string>
  onSelect: (entry: MonthEntry) => void
  /** 줄 아래에 날짜('28일 토요일')도 보인다. 날짜별로 묶지 않은 목록(검색 결과)에서 쓴다 */
  showDate?: boolean
  /**
   * 여러 건 지우기로 고르는 중이면 이 줄을 골랐는지. 체크 칸이 생기고, 줄을 누르면 고치기 대신 고르기가 바뀐다.
   * 저장되지 않은 예정 회차·보내기 전 내역은 고를 수 없다(lib/picking). undefined면 고르는 중이 아니다
   */
  picked?: boolean
  onTogglePick?: (entry: MonthEntry) => void
}

/**
 * 내역 한 줄: 분류 뱃지·분류 이름·표시(몫·예정·보내기 전·반복·합계 제외)·가맹점·메모·결제수단·금액.
 * 내역 목록(달력 날짜 내역 포함)과 검색 결과가 같이 쓴다. 몫은 진우·이서만 보인다
 */
export function TransactionRow({
  entry: tx,
  categories,
  ruleIds,
  onSelect,
  showDate = false,
  picked,
  onTogglePick,
}: Props) {
  const category = categories.get(tx.categoryId)
  const kind = amountKind(tx, categories)
  const excluded = kind === 'excluded'
  const isIncome = kind === 'income'
  const pending = isPendingEntry(tx) ? tx.pending : null
  const rowClass = `row${tx.planned ? ' row-planned' : ''}${pending ? ' row-pending' : ''}`
  const content = (
    <>
      <CategoryBadge category={category} />
      <span className="row-main">
        <span className="row-category">{category?.name ?? '카테고리 없음'}</span>
        <OwnerTag owner={tx.owner} />
        {tx.planned ? (
          <span className="tag tag-planned">예정</span>
        ) : pending ? (
          // 거절된 것은 빨갛게(문구는 줄을 누르면 나오는 시트와 내역 칸 위 안내에)
          <span className="tag tag-pending" data-failed={pending.error !== null}>
            보내기 전
          </span>
        ) : (
          fromLiveRule(tx, ruleIds) && <span className="tag">자동</span>
        )}
        {excluded && <span className="tag">합계에 안 넣음</span>}
      </span>
      {(showDate || tx.merchant || tx.memo || tx.paymentMethod) && (
        // 날짜 · 가맹점 · 메모 · 결제수단. 맨 앞 조각만 구분선 없이(.row-sub > .row-pay:first-child)
        <span className="row-sub">
          {showDate && <span>{dayLabel(tx.date)}</span>}
          {tx.merchant && <span className="row-pay">{tx.merchant}</span>}
          {tx.memo && <span className="row-pay">{tx.memo}</span>}
          {tx.paymentMethod && <span className="row-pay">{tx.paymentMethod}</span>}
        </span>
      )}
      <span className="row-amount amount" data-kind={kind}>
        <span className="sr-only">
          {tx.planned ? '예정 ' : ''}
          {pending ? '보내기 전 ' : ''}
          {isIncome ? '수입' : '지출'}{' '}
        </span>
        {isIncome ? '+' : ''}
        {formatWon(tx.amount)}
      </span>
    </>
  )
  if (picked !== undefined) {
    return (
      <li>
        <label className={`${rowClass} row-pick`} data-picked={picked}>
          <input
            type="checkbox"
            className="row-check"
            checked={picked}
            disabled={!isPickable(tx)}
            onChange={() => onTogglePick?.(tx)}
          />
          {content}
        </label>
      </li>
    )
  }
  return (
    <li>
      <button type="button" className={rowClass} onClick={() => onSelect(tx)}>
        {content}
      </button>
    </li>
  )
}
