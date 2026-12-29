import {
  dayLabel,
  formatNumber,
  formatWon,
  groupByDay,
  type CategoryMap,
  type MonthEntry,
} from '@gagyeboo/shared/ledger'
import { filterSummary } from '../lib/entryFilter'
import { showsDayTotal } from '../lib/ledgerRows'
import { countsInTotals } from '../lib/pending'
import { LedgerRow } from './LedgerRow'

interface Props {
  /** 예정(planned) 반복 회차와 보내기 전 내역도 함께 온다. 표시와 함께 보이고 일별 합계에서 빠진다 */
  transactions: readonly MonthEntry[]
  categories: CategoryMap
  /** 지금 있는 반복 항목 id. 반복 항목이 지워져 연결만 남은 내역에는 '자동' 표시를 하지 않는다 */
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
  /** 달력에서 고른 하루의 내역. 제목에 날짜와 합계를 적고, 넓은 화면에서는 날짜 칸을 뺀다 */
  singleDay?: boolean
}

/** 내역 목록: 날짜 칸이 있는 장부 한 장. 날짜는 그날 첫 줄에만 적고, 맨 아래에 합계를 둔다 */
export function TransactionList({
  transactions,
  categories,
  ruleIds,
  onSelect,
  picked = null,
  onTogglePick,
  filtered = false,
  singleDay = false,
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

  const { count, income, expense } = filterSummary(transactions, categories)
  return (
    <div className="ledger" data-single={singleDay} data-picking={picked !== null}>
      {singleDay && (
        <div className="ledger-day">
          <h3>{dayLabel(days[0].date)}</h3>
          {expense > 0 && <p className="amount">지출 {formatWon(expense)}</p>}
        </div>
      )}
      {/* 칸 이름은 줄마다 화면 읽기용 글자로 따로 읽어 준다 */}
      <div className="ledger-head" aria-hidden="true">
        {picked && <span />}
        <span className="ledger-date">날짜</span>
        <span>
          <span className="wide-only">카테고리</span>
        </span>
        <span>적요</span>
        <span className="wide-only">수입</span>
        <span className="wide-only">지출</span>
        <span className="narrow-only">금액</span>
      </div>
      <ol className="ledger-rows">
        {days.flatMap((day) => {
          const dayTotal = showsDayTotal(day.items, categories) ? day.expense : null
          return day.items.map((tx, index) => (
            <LedgerRow
              key={tx.id}
              entry={tx}
              categories={categories}
              ruleIds={ruleIds}
              onSelect={onSelect}
              index={index}
              count={day.items.length}
              dayTotal={singleDay ? null : dayTotal}
              picked={picked ? picked.has(tx.id) : undefined}
              onTogglePick={onTogglePick}
            />
          ))
        })}
      </ol>
      {!singleDay && (
        <div className="ledger-foot">
          <strong>합계</strong>
          <span>{count}건</span>
          <span className="amount income">
            <span className="sr-only">수입 </span>
            {income > 0 && (
              <>
                <span className="narrow-only">+</span>
                {formatNumber(income)}
              </>
            )}
          </span>
          <span className="amount expense">
            <span className="sr-only">지출 </span>
            {formatNumber(expense)}
          </span>
        </div>
      )}
    </div>
  )
}
