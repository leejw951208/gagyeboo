import {
  dailyAllowance,
  excludedCategoryIds,
  formatWon,
  showsDaily,
  summarizeAllocation,
  type AllocationRow,
  type CategoryMap,
  type IsoDate,
  type MonthEntry,
  type YearMonth,
} from '@gagyeboo/shared/ledger'
import { useState } from 'react'
import { useAllocation, useStartAllocation } from '../data/queries'
import { OwnerTag } from './OwnerTag'

interface Props {
  month: YearMonth
  currentMonth: YearMonth
  today: IsoDate
  /** 그 달 내역(예정 반복 포함) */
  entries: readonly MonthEntry[]
  /** 분류. 합계 제외 분류는 사람 몫이어도 분류로 센다(groupForEntry) */
  categories: CategoryMap
  onOpenSettings: () => void
}

function GroupRow({ row, month, today }: { row: AllocationRow; month: YearMonth; today: IsoDate }) {
  const { group, actual, planned } = row
  const hasPlan = group.amount > 0
  const left = group.amount - actual
  const over = hasPlan && left < 0
  const ratio = hasPlan ? Math.min(actual / group.amount, 1) : 0
  // 하루에 써도 되는 금액: 켠 항목만, 이번 달만. 남는 돈이 없으면 null(이미 넘음·다 씀이 보인다)
  const daily = showsDaily(group) ? dailyAllowance(row, month, today) : null
  return (
    <li className="allocation-row" data-over={over}>
      <div className="allocation-row-head">
        <span className="allocation-title">
          <span className="allocation-name">{group.name}</span>
          {group.owner && <OwnerTag owner={group.owner} />}
        </span>
        <span className="allocation-figures amount">
          {formatWon(actual)}
          {hasPlan && <span className="allocation-plan"> / {formatWon(group.amount)}</span>}
        </span>
      </div>
      {hasPlan && (
        <div className="allocation-track" aria-hidden="true">
          <span className="allocation-bar" style={{ width: `${ratio * 100}%` }} />
        </div>
      )}
      {(hasPlan || planned > 0) && (
        <p className="allocation-sub">
          {hasPlan &&
            (over ? (
              <span className="allocation-over">{formatWon(-left)} 넘음</span>
            ) : left === 0 ? (
              <span>다 씀</span>
            ) : (
              <span>남음 {formatWon(left)}</span>
            ))}
          {planned > 0 && <span>예정 {formatWon(planned)}</span>}
          {daily !== null && <span className="allocation-daily">하루 {formatWon(daily)}</span>}
        </p>
      )}
    </li>
  )
}

/**
 * 분배 탭: 항목마다 이번 달 계획 대비 실제. 실제는 항목에 묶은 분류의 기록으로 세고,
 * 누구 몫 항목(진우·이서, 이름 옆 표시)은 그 사람 몫 기록을 분류와 상관없이 센다(합계 제외 분류는 분류로, groupForEntry).
 * 분배는 달마다 따로 남아서, 지난달은 그때의 항목·계획·묶음으로 보여 준다.
 * 이번 달은 하루 금액 보기를 켠 항목에 하루에 써도 되는 금액을 덧붙인다.
 */
export function AllocationPanel({
  month,
  currentMonth,
  today,
  entries,
  categories,
  onOpenSettings,
}: Props) {
  const query = useAllocation(month)
  const start = useStartAllocation()
  const [error, setError] = useState<string | null>(null)

  if (!query.data) return null
  const { allocation, started } = query.data

  if (!allocation) {
    // 시작은 이번 달부터 적용되므로 지난달 화면에서는 시작 버튼을 두지 않는다
    if (!started && month >= currentMonth) {
      return (
        <div className="empty allocation-start">
          <p>수입을 항목별로 나눠 계획해 보세요.</p>
          <p>생활비·고정비·저축처럼 나눠 두면, 항목마다 이번 달 계획대로 쓰고 있는지 볼 수 있어요.</p>
          <button
            type="button"
            className="primary-button"
            disabled={start.isPending}
            onClick={() =>
              start.mutate(today, {
                onSuccess: onOpenSettings,
                onError: (err) => setError(err.message),
              })
            }
          >
            기본 항목으로 시작
          </button>
          <p className="inline-error" role="alert">
            {error}
          </p>
        </div>
      )
    }
    return (
      <div className="empty">
        <p>이 달은 분배가 없어요.</p>
      </div>
    )
  }

  const summary = summarizeAllocation(allocation, entries, excludedCategoryIds(categories.values()))
  return (
    <div className="allocation">
      <dl className="allocation-head">
        <div>
          <dt>
            수입 <span className="allocation-note">(예정 포함)</span>
          </dt>
          <dd className="amount">{formatWon(summary.income)}</dd>
        </div>
        <div>
          <dt>나눈 돈</dt>
          <dd className="amount">{formatWon(summary.allocated)}</dd>
        </div>
        {summary.unallocated >= 0 && (
          <div>
            <dt>안 나눈 돈</dt>
            <dd className="amount">{formatWon(summary.unallocated)}</dd>
          </div>
        )}
      </dl>
      {summary.unallocated < 0 && (
        <p className="allocation-over allocation-overplan">
          계획이 수입보다 {formatWon(-summary.unallocated)} 많아요
        </p>
      )}

      {summary.rows.length > 0 ? (
        <ol className="allocation-rows">
          {summary.rows.map((row) => (
            <GroupRow key={row.group.id} row={row} month={month} today={today} />
          ))}
        </ol>
      ) : (
        <p className="allocation-empty-groups">항목이 없어요. 분배 설정에서 항목을 추가하세요.</p>
      )}

      {summary.unmapped > 0 && (
        <div className="allocation-unmapped">
          <span>묶지 않은 지출</span>
          <span className="amount">{formatWon(summary.unmapped)}</span>
          <button type="button" className="text-button" onClick={onOpenSettings}>
            분배 설정에서 묶기
          </button>
        </div>
      )}
    </div>
  )
}
