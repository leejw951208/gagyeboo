import { addMonths, monthLabel, type YearMonth } from '../lib/date'
import { ChevronIcon } from './Icons'

interface Props {
  month: YearMonth
  currentMonth: YearMonth
  onChange: (month: YearMonth) => void
}

export function MonthNav({ month, currentMonth, onChange }: Props) {
  return (
    <div className="month-nav">
      <h1 className="month-title" aria-live="polite">
        {monthLabel(month)}
      </h1>
      <div className="month-steps">
        <button
          type="button"
          className="icon-button"
          aria-label="지난달"
          onClick={() => onChange(addMonths(month, -1))}
        >
          <ChevronIcon direction="left" />
        </button>
        <button
          type="button"
          className="icon-button"
          aria-label="다음 달"
          onClick={() => onChange(addMonths(month, 1))}
        >
          <ChevronIcon direction="right" />
        </button>
      </div>
      {month !== currentMonth && (
        <button
          type="button"
          className="link-button back-to-now"
          onClick={() => onChange(currentMonth)}
        >
          이번 달로
        </button>
      )}
    </div>
  )
}
