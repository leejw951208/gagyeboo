import type { Transaction } from '../data/types'
import { expenseByCategory, type CategoryMap, type CategoryShare } from '../lib/ledger'
import { formatWon } from '../lib/money'

interface Props {
  transactions: readonly Transaction[]
  categories: CategoryMap
}

function percent(share: number) {
  const value = Math.round(share * 100)
  return value === 0 && share > 0 ? '1% 미만' : `${value}%`
}

function ShareRow({ row, max }: { row: CategoryShare; max: number }) {
  return (
    <li className="share">
      <div className="share-head">
        <span className="share-name">{row.name}</span>
        <span className="share-pct">{percent(row.share)}</span>
        <span className="share-amount amount">{formatWon(row.amount)}</span>
      </div>
      <div className="share-track" aria-hidden="true">
        <span className="share-bar" style={{ width: `${(row.amount / max) * 100}%` }} />
      </div>
    </li>
  )
}

/** 분류별 지출. 막대 길이는 가장 많이 쓴 분류를 기준으로 한다 */
export function CategoryBreakdown({ transactions, categories }: Props) {
  const { counted, excluded } = expenseByCategory(transactions, categories)

  if (counted.length === 0 && excluded.length === 0) {
    return (
      <div className="empty">
        <p>이 달에 적은 지출이 없어요.</p>
      </div>
    )
  }

  const max = counted[0]?.amount ?? 0
  return (
    <>
      {counted.length > 0 && (
        <ol className="shares">
          {counted.map((row) => (
            <ShareRow key={row.categoryId} row={row} max={max} />
          ))}
        </ol>
      )}
      {excluded.length > 0 && (
        <div className="excluded">
          <h3>지출 합계에서 뺀 분류</h3>
          <ul>
            {excluded.map((row) => (
              <li key={row.categoryId}>
                <span>{row.name}</span>
                <span className="amount">{formatWon(row.amount)}</span>
              </li>
            ))}
          </ul>
        </div>
      )}
    </>
  )
}
