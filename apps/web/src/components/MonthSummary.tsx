import type { Totals } from '../lib/ledger'
import { formatNumber, formatWon } from '../lib/money'
import { TrendIcon } from './Icons'

interface Props {
  totals: Totals
  /** 지난달 기록이 없으면 null */
  previous: Totals | null
}

function comparison(current: number, previous: number) {
  const diff = current - previous
  if (diff === 0) return { direction: null, text: '지난달과 지출이 같아요.' }
  return {
    direction: diff > 0 ? ('up' as const) : ('down' as const),
    text: `지난달보다 지출이 ${formatWon(Math.abs(diff))} ${diff > 0 ? '늘었어요' : '줄었어요'}.`,
  }
}

/**
 * 장부 표지처럼 남은 돈을 크게 적고 회계식 두 줄을 긋는다.
 * 그 아래 칸막이로 나눈 수입·지출, 맨 아래에 지난달 대비와 합계 제외 기록.
 */
export function MonthSummary({ totals, previous }: Props) {
  const negative = totals.remaining < 0
  const delta = previous ? comparison(totals.expense, previous.expense) : null

  return (
    <section className="summary" aria-label="이번 달 합계">
      <dl className="figures">
        <div className="figure figure-total">
          <dt>남은 돈</dt>
          <dd className={`hero-amount${negative ? ' negative' : ''}`}>
            {negative ? '−' : ''}
            {formatNumber(Math.abs(totals.remaining))}
            <span className="won">원</span>
          </dd>
        </div>
        <div className="figure">
          <dt>수입</dt>
          <dd className="figure-amount income">{formatWon(totals.income)}</dd>
        </div>
        <div className="figure">
          <dt>지출</dt>
          <dd className="figure-amount expense">{formatWon(totals.expense)}</dd>
        </div>
      </dl>
      {(delta || totals.excludedExpense > 0) && (
        <div className="summary-notes">
          {delta && (
            <p className={delta.direction ? `delta delta-${delta.direction}` : 'delta'}>
              {delta.direction && <TrendIcon direction={delta.direction} />}
              <span>{delta.text}</span>
            </p>
          )}
          {totals.excludedExpense > 0 && (
            <p>저축처럼 지출 합계에서 뺀 기록 {formatWon(totals.excludedExpense)}</p>
          )}
        </div>
      )}
    </section>
  )
}
