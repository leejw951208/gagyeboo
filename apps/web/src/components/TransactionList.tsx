import {
  dayLabel,
  formatWon,
  groupByDay,
  type CategoryMap,
  type MonthEntry,
} from '@gagyeboo/shared/ledger'
import { amountKind } from '../lib/amountKind'
import { fromLiveRule } from '../lib/occurrence'
import { CategoryBadge } from './CategoryBadge'

interface Props {
  /** 예정(planned) 반복 회차도 함께 온다. 흐리게 보이고 일별 합계에서 빠진다 */
  transactions: readonly MonthEntry[]
  categories: CategoryMap
  /** 지금 있는 반복 항목 id. 반복 항목이 지워져 연결만 남은 내역에는 '반복' 표시를 하지 않는다 */
  ruleIds: ReadonlySet<string>
  onSelect: (entry: MonthEntry) => void
  /**
   * 여러 건 지우기로 고르는 중이면 고른 내역 id. 줄마다 체크 칸이 생기고, 줄을 누르면 고치기 대신 고르기가 바뀐다.
   * 예정 내역은 고를 수 없다. 없으면(달력의 그날 내역 등) 고르지 않는다
   */
  picked?: ReadonlySet<string> | null
  onTogglePick?: (entry: MonthEntry) => void
  /** 필터로 거른 목록인지. 남은 내역이 없을 때 안내가 달라진다 */
  filtered?: boolean
}

export function TransactionList({
  transactions,
  categories,
  ruleIds,
  onSelect,
  picked = null,
  onTogglePick,
  filtered = false,
}: Props) {
  const days = groupByDay(transactions, categories, (e) => !e.planned)

  if (days.length === 0 && filtered) {
    return (
      <div className="empty">
        <p>조건에 맞는 내역이 없어요.</p>
      </div>
    )
  }

  if (days.length === 0) {
    return (
      <div className="empty">
        <p>이 달에 적은 내역이 없어요.</p>
        <p>
          오른쪽 아래 <strong>+ 기록</strong> 버튼을 눌러 첫 내역을 적어 보세요.
        </p>
      </div>
    )
  }

  return (
    <ol className="days">
      {days.map((day) => (
        <li key={day.date} className="day">
          <div className="day-head">
            <h3>{dayLabel(day.date)}</h3>
            <p className="day-total">
              {day.income > 0 && <span className="income">+{formatWon(day.income)}</span>}
              {day.expense > 0 && <span className="expense">−{formatWon(day.expense)}</span>}
            </p>
          </div>
          <ul className="rows">
            {day.items.map((tx) => {
              const category = categories.get(tx.categoryId)
              const kind = amountKind(tx, categories)
              const excluded = kind === 'excluded'
              const isIncome = kind === 'income'
              const rowClass = `row${tx.planned ? ' row-planned' : ''}`
              const content = (
                <>
                  <CategoryBadge category={category} />
                  <span className="row-main">
                    <span className="row-category">{category?.name ?? '분류 없음'}</span>
                    {tx.planned ? (
                      <span className="tag tag-planned">예정</span>
                    ) : (
                      fromLiveRule(tx, ruleIds) && <span className="tag">반복</span>
                    )}
                    {excluded && <span className="tag">합계 제외</span>}
                  </span>
                  {(tx.memo || tx.paymentMethod) && (
                    <span className="row-sub">
                      {tx.memo && <span>{tx.memo}</span>}
                      {tx.paymentMethod && <span className="row-pay">{tx.paymentMethod}</span>}
                    </span>
                  )}
                  <span className="row-amount amount" data-kind={kind}>
                    <span className="sr-only">
                      {tx.planned ? '예정 ' : ''}
                      {isIncome ? '수입' : '지출'}{' '}
                    </span>
                    {isIncome ? '+' : ''}
                    {formatWon(tx.amount)}
                  </span>
                </>
              )
              if (picked) {
                const checked = picked.has(tx.id)
                return (
                  <li key={tx.id}>
                    <label className={`${rowClass} row-pick`} data-picked={checked}>
                      <input
                        type="checkbox"
                        className="row-check"
                        checked={checked}
                        disabled={tx.planned}
                        onChange={() => onTogglePick?.(tx)}
                      />
                      {content}
                    </label>
                  </li>
                )
              }
              return (
                <li key={tx.id}>
                  <button type="button" className={rowClass} onClick={() => onSelect(tx)}>
                    {content}
                  </button>
                </li>
              )
            })}
          </ul>
        </li>
      ))}
    </ol>
  )
}
