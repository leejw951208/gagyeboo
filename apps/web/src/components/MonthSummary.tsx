import { formatWon, type Totals } from '@gagyeboo/shared/ledger'
import { useState } from 'react'
import type { OwnerTotal } from '../lib/ownerTotals'
import { expenseWithPlanned } from '../lib/plannedTotal'

interface Props {
  totals: Totals
  /** 지난달 기록이 없으면 null */
  previous: Totals | null
  /** 날짜가 오기 전의 반복 회차 합. 합계에는 넣지 않고 안내만 한다 */
  planned: Totals
  /** 지출 합계에서 뺀 분류 이름(금액이 큰 순서) */
  excludedNames: readonly string[]
  /** 사람별 지출(공용 · 진우 · 이서, lib/ownerTotals). 그달 지출이 없으면 null(보이지 않는다) */
  ownerTotals: readonly OwnerTotal[] | null
}

function signedWon(amount: number) {
  return amount < 0 ? `−${formatWon(-amount)}` : formatWon(amount)
}

function comparison(current: number, previous: number) {
  const diff = current - previous
  if (diff === 0) return '지난달과 지출이 같아요.'
  return `지난달보다 지출이 ${formatWon(Math.abs(diff))} ${diff > 0 ? '늘었어요' : '줄었어요'}.`
}

function plannedNote(planned: Totals): string | null {
  const parts = [
    planned.income > 0 ? `수입 ${formatWon(planned.income)}` : null,
    planned.expense > 0 ? `지출 ${formatWon(planned.expense)}` : null,
  ].filter(Boolean)
  // 날짜가 오기 전의 내역(반복 회차·직접 적은 것)
  return parts.length > 0 ? `예정 ${parts.join(' · ')}` : null
}

/**
 * 장부의 합계 줄처럼 수입·지출을 적고, 남은 돈 아래에 두 줄을 긋는다.
 * 좁은 화면에서는 남은 돈·수입·지출만 보이고 '자세히 보기'로 나머지를 펼친다(펼친 상태는 기억하지 않는다)
 */
export function MonthSummary({ totals, previous, planned, excludedNames, ownerTotals }: Props) {
  const note = plannedNote(planned)
  const [open, setOpen] = useState(false)
  const withPlanned = expenseWithPlanned(totals, planned)
  return (
    <section className="summary month-summary" data-open={open} aria-label="이번 달 합계">
      <dl className="ledger-sum">
        <div className="sum-row sum-detail">
          <dt>수입</dt>
          <dd className="amount income">{formatWon(totals.income)}</dd>
        </div>
        <div className="sum-row sum-detail">
          <dt>지출</dt>
          <dd className="amount expense">{formatWon(totals.expense)}</dd>
        </div>
        {withPlanned !== null && (
          // 지금까지 쓴 지출 + 날짜가 오기 전의 예정 지출. 남은 돈 계산에는 넣지 않아 지출 아래 옅은 줄로 둔다
          <div className="sum-row sum-sub sum-detail">
            <dt>이달 예상 지출</dt>
            <dd className="amount">{formatWon(withPlanned)}</dd>
          </div>
        )}
        <div className="sum-row sum-total">
          <dt>남은 돈</dt>
          <dd className={`amount${totals.remaining < 0 ? ' negative' : ''}`}>
            {signedWon(totals.remaining)}
          </dd>
        </div>
      </dl>
      <p className="sum-brief">
        <span className="amount income">수입 {formatWon(totals.income)}</span>
        <span className="amount expense">지출 {formatWon(totals.expense)}</span>
      </p>
      {ownerTotals && (
        // 사람별 지출(그달). 사이드바가 좁아도 줄이 꺾이지 않게 한 사람에 한 줄
        <dl className="sum-owners sum-detail" aria-label="사람별 지출">
          {ownerTotals.map((row) => (
            <div key={row.owner}>
              <dt>{row.label}</dt>
              <dd className="amount">{formatWon(row.amount)}</dd>
            </div>
          ))}
        </dl>
      )}
      <div className="sum-notes sum-detail">
        {previous && <p>{comparison(totals.expense, previous.expense)}</p>}
        {totals.excludedExpense > 0 && (
          <p>
            합계에 넣지 않은 기록 {formatWon(totals.excludedExpense)}
            {excludedNames.length > 0 && ` (${excludedNames.join(', ')})`}
          </p>
        )}
        {note && <p>{note}</p>}
      </div>
      <button
        type="button"
        className="text-button sum-toggle"
        aria-expanded={open}
        onClick={() => setOpen(!open)}
      >
        {open ? '접기' : '자세히 보기'}
      </button>
    </section>
  )
}
