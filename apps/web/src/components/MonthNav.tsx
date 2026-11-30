import { addMonths, monthLabel, type YearMonth } from '@gagyeboo/shared/ledger'

interface Props {
  month: YearMonth
  currentMonth: YearMonth
  onChange: (month: YearMonth) => void
}

function Chevron({ direction }: { direction: 'left' | 'right' }) {
  return (
    <svg viewBox="0 0 20 20" width="20" height="20" aria-hidden="true">
      <path
        d={direction === 'left' ? 'M12.5 4.5 7 10l5.5 5.5' : 'M7.5 4.5 13 10l-5.5 5.5'}
        fill="none"
        stroke="currentColor"
        strokeWidth="1.8"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  )
}

export function MonthNav({ month, currentMonth, onChange }: Props) {
  return (
    <div className="month-nav">
      <button
        type="button"
        className="icon-button"
        aria-label="지난달"
        onClick={() => onChange(addMonths(month, -1))}
      >
        <Chevron direction="left" />
      </button>
      <h1 className="month-title" aria-live="polite">
        {monthLabel(month)}
      </h1>
      <button
        type="button"
        className="icon-button"
        aria-label="다음 달"
        onClick={() => onChange(addMonths(month, 1))}
      >
        <Chevron direction="right" />
      </button>
      {month !== currentMonth && (
        <button type="button" className="text-button back-to-now" onClick={() => onChange(currentMonth)}>
          이번 달로
        </button>
      )}
    </div>
  )
}
