import {
  calendarWeeks,
  dayLabel,
  formatWon,
  groupByDay,
  shortWon,
  type CategoryMap,
  type DayGroup,
  type IsoDate,
  type MonthEntry,
  type YearMonth,
} from '@gagyeboo/shared/ledger'
import { calendarDayLines } from '../lib/calendarDay'
import { countsInTotals, isPendingEntry } from '../lib/pending'
import { TransactionList } from './TransactionList'

interface Props {
  month: YearMonth
  today: IsoDate
  /** 그 달 내역. 예정(날짜가 오늘보다 뒤)과 보내기 전 내역(합계에 넣지 않는다)도 함께 온다 */
  transactions: readonly MonthEntry[]
  categories: CategoryMap
  /** 지금 있는 반복 항목 id(목록의 '자동' 표시) */
  ruleIds: ReadonlySet<string>
  /** 고른 날. 저장한 날짜를 따라가도록 App이 들고 있다 */
  selected: IsoDate
  onSelectDay: (date: IsoDate) => void
  onSelect: (entry: MonthEntry) => void
  /** 그 날짜로 새 내역 기록 */
  onAdd: (date: IsoDate) => void
  /** 필터로 거른 내역인지. 고른 날에 남은 내역이 없을 때 안내가 달라진다 */
  filtered?: boolean
}

const WEEKDAYS = ['일', '월', '화', '수', '목', '금', '토']

type DayTotals = Pick<DayGroup, 'income' | 'expense' | 'excludedExpense'>

/** 그 주의 i번째 칸이 앞뒤 달일 때 적을 날짜 숫자. 같은 주에 있는 이 달 날짜에서 센다 */
function outsideDay(week: readonly (IsoDate | null)[], i: number): number {
  const known = week.findIndex((d) => d !== null)
  const date = new Date(`${week[known]}T00:00:00Z`)
  date.setUTCDate(date.getUTCDate() + i - known)
  return date.getUTCDate()
}

/** 화면 읽기용 문장. 칸에는 줄인 금액만 보이므로 정확한 금액을 읽어 준다 */
function describe(
  date: IsoDate,
  real: DayTotals | undefined,
  planned: DayTotals | undefined,
  count: number,
  pendingCount: number,
) {
  const parts = [dayLabel(date)]
  if (real?.income) parts.push(`수입 ${formatWon(real.income)}`)
  if (real?.expense) parts.push(`지출 ${formatWon(real.expense)}`)
  if (real?.excludedExpense) parts.push(`합계에 안 넣는 지출 ${formatWon(real.excludedExpense)}`)
  if (planned?.income) parts.push(`예정 수입 ${formatWon(planned.income)}`)
  if (planned?.expense) parts.push(`예정 지출 ${formatWon(planned.expense)}`)
  if (planned?.excludedExpense) {
    parts.push(`합계에 안 넣는 예정 지출 ${formatWon(planned.excludedExpense)}`)
  }
  if (count > 0) parts.push(`내역 ${count}건`)
  if (pendingCount > 0) parts.push(`보내기 전 ${pendingCount}건`)
  return parts.join(', ')
}

/**
 * 내역 달력 보기. 필터가 걸려 있으면 거른 내역만 받는다(칸 금액·그날 내역 모두). 칸마다 그날 수입(파랑)·지출(빨강)·합계 제외 지출(회색, 저축·투자 등)을
 * 줄여 적고, 예정(날짜가 오늘보다 뒤)은 흐리게. 합계 규칙은 목록의 일별 합계와 같다(보내기 전 내역은 금액에 넣지 않고 점으로만 표시).
 * 앞뒤 달의 칸에는 날짜만 옅게 적고 누를 수 없다. 날짜를 누르면 아래에 그날 내역과 '+ 이 날 기록'.
 */
export function TransactionCalendar({
  month,
  today,
  transactions,
  categories,
  ruleIds,
  selected,
  onSelectDay,
  onSelect,
  onAdd,
  filtered = false,
}: Props) {
  const real = new Map(
    groupByDay(transactions, categories, countsInTotals).map((d) => [d.date, d]),
  )
  const pendingByDay = new Map<IsoDate, number>()
  for (const e of transactions) {
    if (isPendingEntry(e)) pendingByDay.set(e.date, (pendingByDay.get(e.date) ?? 0) + 1)
  }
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
            if (!date) {
              return (
                <span key={`${w}-${i}`} className="calendar-day calendar-outside" aria-hidden="true">
                  <span className="calendar-date">{outsideDay(week, i)}</span>
                </span>
              )
            }
            const r = real.get(date)
            const p = planned.get(date)
            const pendingCount = pendingByDay.get(date) ?? 0
            const count = (r?.items.length ?? 0) - pendingCount
            return (
              <button
                key={date}
                type="button"
                className="calendar-day"
                data-weekday={i}
                data-today={date === today}
                aria-pressed={date === selected}
                aria-label={describe(date, r, p, count, pendingCount)}
                onClick={() => onSelectDay(date)}
              >
                <span className="calendar-date">{Number(date.slice(8))}</span>
                {pendingCount > 0 && <span className="calendar-pending" aria-hidden="true" />}
                {calendarDayLines(r, p).map((line) => (
                  <span
                    key={line.kind}
                    className="calendar-amount"
                    data-kind={line.kind}
                    data-planned={line.planned}
                  >
                    {shortWon(line.amount)}
                  </span>
                ))}
              </button>
            )
          }),
        )}
      </div>

      <section className="calendar-detail" aria-label={`${dayLabel(selected)} 내역`}>
        {dayItems.length > 0 ? (
          <TransactionList
            transactions={dayItems}
            categories={categories}
            ruleIds={ruleIds}
            onSelect={onSelect}
            singleDay
          />
        ) : (
          <p className="calendar-empty">
            <strong>{dayLabel(selected)}</strong>{' '}
            {filtered ? '조건에 맞는 내역이 없어요.' : '내역이 없어요.'}
          </p>
        )}
        <button type="button" className="day-add" onClick={() => onAdd(selected)}>
          + 이 날 기록
        </button>
      </section>
    </div>
  )
}
