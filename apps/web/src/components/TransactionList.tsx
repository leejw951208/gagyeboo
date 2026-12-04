import {
  dayLabel,
  formatWon,
  groupByDay,
  type CategoryMap,
  type MonthEntry,
} from '@gagyeboo/shared/ledger'
import { countsInTotals } from '../lib/pending'
import { TransactionRow } from './TransactionRow'

interface Props {
  /** 예정(planned) 반복 회차와 보내기 전 내역도 함께 온다. 표시와 함께 보이고 일별 합계에서 빠진다 */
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
  const days = groupByDay(transactions, categories, countsInTotals)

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
            {day.items.map((tx) => (
              <TransactionRow
                key={tx.id}
                entry={tx}
                categories={categories}
                ruleIds={ruleIds}
                onSelect={onSelect}
                picked={picked ? picked.has(tx.id) : undefined}
                onTogglePick={onTogglePick}
              />
            ))}
          </ul>
        </li>
      ))}
    </ol>
  )
}
