import {
  categoryStyle,
  expenseByCategory,
  formatWon,
  monthLimitStatuses,
  type Category,
  type CategoryMap,
  type CategoryShare,
  type LimitStatus,
  type Transaction,
  type YearMonth,
} from '@gagyeboo/shared/ledger'
import { CategoryBadge } from './CategoryBadge'

interface Props {
  month: YearMonth
  /** 그 달 기록된 내역(예정 반복 제외) */
  transactions: readonly Transaction[]
  categories: CategoryMap
}

function percent(share: number) {
  const value = Math.round(share * 100)
  return value === 0 && share > 0 ? '1% 미만' : `${value}%`
}

/** 한도 줄의 색: 넘으면 빨강(over), 80% 이상이면 주황(near) */
const limitLevel = (status: LimitStatus) =>
  status.exceeded ? 'over' : status.nearLimit ? 'near' : 'ok'

/** 분류 줄 아래 한도 문구: '한도 300,000원 · 남음 50,000원' / '· 20,000원 넘음'. 딱 한도만큼이면 '다 씀' */
function LimitLine({ status }: { status: LimitStatus }) {
  const rest = status.exceeded
    ? `${formatWon(status.over)} 넘음`
    : status.left === 0
      ? '다 씀'
      : `남음 ${formatWon(status.left)}`
  return (
    <p className="share-limit" data-level={limitLevel(status)}>
      한도 {formatWon(status.limit)} · {rest}
    </p>
  )
}

/** 막대는 분류 색으로 칠한다. 분류를 찾지 못하면 회색 */
function ShareRow({
  row,
  max,
  category,
  limit,
}: {
  row: CategoryShare
  max: number
  category?: Category
  limit?: LimitStatus
}) {
  const color = category ? categoryStyle(category).color : 'gray'
  return (
    <li className="share" data-limit={limit ? limitLevel(limit) : undefined}>
      <CategoryBadge category={category} />
      <div className="share-head">
        <span className="share-name">{row.name}</span>
        <span className="share-pct">{percent(row.share)}</span>
        <span className="share-amount amount">{formatWon(row.amount)}</span>
      </div>
      <div className="share-track" aria-hidden="true">
        <span
          className="share-bar"
          data-cat-color={color}
          style={{ width: `${(row.amount / max) * 100}%` }}
        />
      </div>
      {limit && <LimitLine status={limit} />}
    </li>
  )
}

/** 분류별 지출. 막대 길이는 가장 많이 쓴 분류를 기준으로 한다. 한도가 있는 분류는 줄 아래에 한도 대비 남은·넘은 금액 */
export function CategoryBreakdown({ month, transactions, categories }: Props) {
  const { counted, excluded } = expenseByCategory(transactions, categories)

  if (counted.length === 0 && excluded.length === 0) {
    return (
      <div className="empty">
        <p>이 달에 적은 지출이 없어요.</p>
      </div>
    )
  }

  // 앱 안 알림과 같은 계산(그 달 기록된 지출 대비 한도)
  const limits = new Map(
    monthLimitStatuses([...categories.values()], transactions, month).map((s) => [s.categoryId, s]),
  )
  const max = counted[0]?.amount ?? 0
  return (
    <>
      {counted.length > 0 && (
        <ol className="shares">
          {counted.map((row) => (
            <ShareRow
              key={row.categoryId}
              row={row}
              max={max}
              category={categories.get(row.categoryId)}
              limit={limits.get(row.categoryId)}
            />
          ))}
        </ol>
      )}
      {excluded.length > 0 && (
        <div className="excluded">
          <h3>지출 합계에서 뺀 분류</h3>
          <ul>
            {excluded.map((row) => {
              const limit = limits.get(row.categoryId)
              return (
                <li key={row.categoryId} data-limit={limit ? limitLevel(limit) : undefined}>
                  <span className="excluded-name">
                    <CategoryBadge category={categories.get(row.categoryId)} size="sm" />
                    {row.name}
                  </span>
                  <span className="amount">{formatWon(row.amount)}</span>
                  {limit && <LimitLine status={limit} />}
                </li>
              )
            })}
          </ul>
        </div>
      )}
    </>
  )
}
