import type { Transaction } from '../data/types'
import { dayLabel } from '../lib/date'
import { groupByDay, isExcluded, type CategoryMap } from '../lib/ledger'
import { formatWon } from '../lib/money'

interface Props {
  transactions: readonly Transaction[]
  categories: CategoryMap
  onSelect: (tx: Transaction) => void
}

export function TransactionList({ transactions, categories, onSelect }: Props) {
  const days = groupByDay(transactions, categories)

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
              {day.expense > 0 && <span>−{formatWon(day.expense)}</span>}
            </p>
          </div>
          <ul className="rows">
            {day.items.map((tx) => {
              const category = categories.get(tx.categoryId)
              const excluded = isExcluded(tx, categories)
              const isIncome = tx.type === 'income'
              return (
                <li key={tx.id}>
                  <button type="button" className="row" onClick={() => onSelect(tx)}>
                    <span className="row-main">
                      <span className="row-category">{category?.name ?? '분류 없음'}</span>
                      {excluded && <span className="tag">합계 제외</span>}
                    </span>
                    {(tx.memo || tx.paymentMethod) && (
                      <span className="row-sub">
                        {tx.memo && <span>{tx.memo}</span>}
                        {tx.paymentMethod && <span className="row-pay">{tx.paymentMethod}</span>}
                      </span>
                    )}
                    <span className={`row-amount amount${isIncome ? ' income' : ''}`}>
                      <span className="sr-only">{isIncome ? '수입' : '지출'} </span>
                      {isIncome ? '+' : ''}
                      {formatWon(tx.amount)}
                    </span>
                  </button>
                </li>
              )
            })}
          </ul>
        </li>
      ))}
    </ol>
  )
}
