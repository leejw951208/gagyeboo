import type { Totals } from '../lib/ledger'
import { formatWon } from '../lib/money'

interface Props {
  totals: Totals
  /** 지난달 기록이 없으면 null */
  previous: Totals | null
}

function signedWon(amount: number) {
  return amount < 0 ? `−${formatWon(-amount)}` : formatWon(amount)
}

function comparison(current: number, previous: number) {
  const diff = current - previous
  if (diff === 0) return '지난달과 지출이 같아요.'
  return `지난달보다 지출이 ${formatWon(Math.abs(diff))} ${diff > 0 ? '늘었어요' : '줄었어요'}.`
}

/** 장부의 합계 줄처럼 수입·지출을 적고, 남은 돈 아래에 두 줄을 긋는다 */
export function MonthSummary({ totals, previous }: Props) {
  return (
    <section className="summary" aria-label="이번 달 합계">
      <dl className="ledger-sum">
        <div className="sum-row">
          <dt>수입</dt>
          <dd className="amount income">{formatWon(totals.income)}</dd>
        </div>
        <div className="sum-row">
          <dt>지출</dt>
          <dd className="amount">{formatWon(totals.expense)}</dd>
        </div>
        <div className="sum-row sum-total">
          <dt>남은 돈</dt>
          <dd className={`amount${totals.remaining < 0 ? ' negative' : ''}`}>
            {signedWon(totals.remaining)}
          </dd>
        </div>
      </dl>
      <div className="sum-notes">
        {previous && <p>{comparison(totals.expense, previous.expense)}</p>}
        {totals.excludedExpense > 0 && (
          <p>저축처럼 지출 합계에서 뺀 기록 {formatWon(totals.excludedExpense)}</p>
        )}
      </div>
    </section>
  )
}
