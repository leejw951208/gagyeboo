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
import { useState } from 'react'
import { shownLimit, summaryRows } from '../lib/categorySummary'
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

/** 접힌 목록의 한 줄: 뱃지·이름·비율·금액. 합계에서 뺀 줄은 비율 대신 '합계에 안 넣음'. 한도 문구는 80% 이상일 때만 받는다 */
function ShareLine({
  row,
  excluded,
  category,
  limit,
}: {
  row: CategoryShare
  excluded: boolean
  category?: Category
  limit?: LimitStatus
}) {
  return (
    <li className="share-line" data-limit={limit ? limitLevel(limit) : undefined}>
      <CategoryBadge category={category} size="sm" />
      <span className="share-name">{row.name}</span>
      <span className="share-pct">{excluded ? '합계에 안 넣음' : percent(row.share)}</span>
      <span className="share-amount amount">{formatWon(row.amount)}</span>
      {limit && <LimitLine status={limit} />}
    </li>
  )
}

/** 막대는 분류 색으로 칠한다. 분류를 찾지 못하면 회색 */
const barColor = (category?: Category) => (category ? categoryStyle(category).color : 'gray')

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
  const color = barColor(category)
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

/**
 * 분류별 지출. 처음에는 접어서 분류 색으로 나눈 누적 막대 한 줄과 많이 쓴 분류 3개(한도 80% 이상 분류 포함)만 보이고,
 * '카테고리 N개 모두 보기'로 펼치면 줄마다 막대(가장 많이 쓴 분류 기준)와 한도 문구, 합계에서 뺀 기록까지 보인다.
 * 합계에서 뺀 기록은 분류별로 모으고, 그 분류의 지출 일부만 합계 제외면 같은 분류가 위 목록에도 있다.
 * 펼친 상태는 기억하지 않는다
 */
export function CategoryBreakdown({ month, transactions, categories }: Props) {
  const [expanded, setExpanded] = useState(false)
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
  // 합계에서 뺀 줄의 한도: 분류가 합계 제외인 줄만. 지출 1건 합계 제외 줄(예: 식비)은 그 분류 한도에 세지 않는다
  const excludedLimits = new Map(
    [...limits].filter(([categoryId]) => categories.get(categoryId)?.excludeFromTotal === true),
  )
  const summary = summaryRows(counted, excluded, limits, excludedLimits)
  const toggle = summary.hasMore && (
    <button
      type="button"
      className="text-button share-more"
      aria-expanded={expanded}
      onClick={() => setExpanded(!expanded)}
    >
      {expanded ? '접기' : `카테고리 ${summary.total}개 모두 보기`}
    </button>
  )

  if (!expanded || !summary.hasMore) {
    return (
      <>
        {counted.length > 0 && (
          <div className="share-stack" aria-hidden="true">
            {counted.map((row) => (
              <span
                key={row.categoryId}
                data-cat-color={barColor(categories.get(row.categoryId))}
                style={{ flexGrow: row.amount }}
              />
            ))}
          </div>
        )}
        {summary.rows.length > 0 && (
          <ul className="share-compact">
            {summary.rows.map(({ row, excluded: isExcluded }) => (
              <ShareLine
                key={row.categoryId}
                row={row}
                excluded={isExcluded}
                category={categories.get(row.categoryId)}
                limit={shownLimit((isExcluded ? excludedLimits : limits).get(row.categoryId))}
              />
            ))}
          </ul>
        )}
        {toggle}
      </>
    )
  }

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
          <h4>지출 합계에 넣지 않은 기록</h4>
          <ul>
            {excluded.map((row) => {
              const limit = excludedLimits.get(row.categoryId)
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
      {toggle}
    </>
  )
}
