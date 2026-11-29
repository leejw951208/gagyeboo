import type { MonthEntry } from '../data/types'
import { calendarWeeks, dayLabel, type IsoDate, type YearMonth } from '../lib/date'
import { groupByDay, type CategoryMap, type DayGroup } from '../lib/ledger'
import { formatWon, shortWon } from '../lib/money'
import { TransactionList } from './TransactionList'

interface Props {
  month: YearMonth
  today: IsoDate
  /** 그 달 내역. 예정 반복 회차도 함께 온다 */
  transactions: readonly MonthEntry[]
  categories: CategoryMap
  /** 고른 날. 저장한 날짜를 따라가도록 App이 들고 있다 */
  selected: IsoDate
  onSelectDay: (date: IsoDate) => void
  onSelect: (entry: MonthEntry) => void
  /** 그 날짜로 새 내역 기록 */
  onAdd: (date: IsoDate) => void
}

const WEEKDAYS = ['일', '월', '화', '수', '목', '금', '토']

type DayTotals = Pick<DayGroup, 'income' | 'expense'>

/** 칸의 한 줄: 실제 합계가 있으면 그것을, 없고 예정만 있으면 흐리게 */
function Line({ real, planned, income }: { real: number; planned: number; income?: boolean }) {
  if (real > 0) {
    return <span className={`calendar-amount${income ? ' income' : ''}`}>{shortWon(real)}</span>
  }
  if (planned > 0) return <span className="calendar-amount calendar-planned">{shortWon(planned)}</span>
  return null
}

/** 화면 읽기용 문장. 칸에는 줄인 금액만 보이므로 정확한 금액을 읽어 준다 */
function describe(
  date: IsoDate,
  real: DayTotals | undefined,
  planned: DayTotals | undefined,
  count: number,
) {
  const parts = [dayLabel(date)]
  if (real?.expense) parts.push(`지출 ${formatWon(real.expense)}`)
  if (real?.income) parts.push(`수입 ${formatWon(real.income)}`)
  if (planned?.expense) parts.push(`예정 지출 ${formatWon(planned.expense)}`)
  if (planned?.income) parts.push(`예정 수입 ${formatWon(planned.income)}`)
  if (count > 0) parts.push(`내역 ${count}건`)
  return parts.join(', ')
}

/**
 * 내역 달력 보기. 칸마다 그날 지출(검정)·수입(파랑) 합계를 줄여 적고, 예정 반복은 흐리게.
 * 합계 규칙은 목록의 일별 합계와 같다. 날짜를 누르면 아래에 그날 내역과 '+ 이 날 기록'.
 */
export function TransactionCalendar({
  month,
  today,
  transactions,
  categories,
  selected,
  onSelectDay,
  onSelect,
  onAdd,
}: Props) {
  const real = new Map(
    groupByDay(transactions, categories, (e) => !e.planned).map((d) => [d.date, d]),
  )
  const planned = new Map(
    groupByDay(
      transactions.filter((e) => e.planned),
      categories,
    ).map((d) => [d.date, d]),
  )
  const dayItems = transactions.filter((e) => e.date === selected)

  return (
    <div className="calendar">
      <div className="calendar-weekdays" aria-hidden="true">
        {WEEKDAYS.map((w, i) => (
          <span key={w} data-weekday={i}>
            {w}
          </span>
        ))}
      </div>
      <div className="calendar-grid">
        {calendarWeeks(month).flatMap((week, w) =>
          week.map((date, i) => {
            if (!date) return <span key={`${w}-${i}`} className="calendar-blank" />
            const r = real.get(date)
            const p = planned.get(date)
            // 합계에서 빠지는 내역(저축 등)만 있는 날도 비어 보이지 않게 점을 찍는다
            const count = r?.items.length ?? 0
            const shown = Boolean(r?.expense || r?.income || p?.expense || p?.income)
            return (
              <button
                key={date}
                type="button"
                className="calendar-day"
                data-weekday={i}
                data-today={date === today}
                aria-pressed={date === selected}
                aria-label={describe(date, r, p, count)}
                onClick={() => onSelectDay(date)}
              >
                <span className="calendar-date">{Number(date.slice(8))}</span>
                <Line real={r?.expense ?? 0} planned={p?.expense ?? 0} />
                <Line real={r?.income ?? 0} planned={p?.income ?? 0} income />
                {count > 0 && !shown && <span className="calendar-dot" aria-hidden="true" />}
              </button>
            )
          }),
        )}
      </div>

      <section className="calendar-detail" aria-label={`${dayLabel(selected)} 내역`}>
        {dayItems.length > 0 ? (
          <TransactionList transactions={dayItems} categories={categories} onSelect={onSelect} />
        ) : (
          <p className="calendar-empty">
            <strong>{dayLabel(selected)}</strong> 내역이 없어요.
          </p>
        )}
        <button type="button" className="category-add-open" onClick={() => onAdd(selected)}>
          + 이 날 기록
        </button>
      </section>
    </div>
  )
}
