import {
  SHARED_OWNER,
  allocationLineLabel,
  dailyAllowance,
  excludedCategoryIds,
  formatWon,
  isOwnerLine,
  summarizeAllocation,
  type AllocationRow,
  type CategoryMap,
  type IsoDate,
  type MonthEntry,
  type YearMonth,
} from '@gagyeboo/shared/ledger'
import { useState } from 'react'
import { useAllocation, usePeople, useStartAllocation } from '../data/queries'
import { HelpTip } from './HelpTip'

interface Props {
  month: YearMonth
  currentMonth: YearMonth
  today: IsoDate
  /** 그 달 내역(예정 반복 포함) */
  entries: readonly MonthEntry[]
  /** 분류. 합계 제외 분류의 지출은 누구 몫과 상관없이 저축·투자 줄로 센다(lineForEntry) */
  categories: CategoryMap
  /** 고정비로 표시한 반복 항목 id(fixedCostRuleIds). 공용 몫인 그 회차만 고정비로 센다 */
  fixedRuleIds: ReadonlySet<string>
  onOpenSettings: () => void
}

function LineRow({ row, month, today }: { row: AllocationRow; month: YearMonth; today: IsoDate }) {
  const { line, actual, planned } = row
  const people = usePeople()
  const hasPlan = line.amount > 0
  const left = line.amount - actual
  const over = hasPlan && left < 0
  const ratio = hasPlan ? Math.min(actual / line.amount, 1) : 0
  // 하루에 써도 되는 금액: 하루 금액 보기를 켠 줄만, 이번 달만. 남는 돈이 없으면 null(이미 넘음·다 씀이 보인다)
  const daily = dailyAllowance(row, month, today)
  return (
    <li className="allocation-row" data-over={over}>
      <div className="allocation-row-head">
        <span className="allocation-name">
          {allocationLineLabel(line.line, people)}
          {line.line === 'fixed' && (
            <>
              {' '}
              <HelpTip label="고정비 설명">
                자동 기록에서 '고정비로 세기'를 켠 공용 몫 지출이 고정비예요. 켜지 않은 자동 기록은 누구 몫인지에 따라 세고, 합계에 넣지 않는 카테고리(저축 등)는
                저축·투자로 가요.
              </HelpTip>
            </>
          )}
        </span>
        <span className="allocation-figures amount">
          {formatWon(actual)}
          {hasPlan && <span className="allocation-plan"> / {formatWon(line.amount)}</span>}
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
          {daily !== null && <span className="allocation-daily">하루에 {formatWon(daily)}까지</span>}
        </p>
      )}
    </li>
  )
}

/**
 * 분배 탭: 공용·사람·고정·저축·투자 줄마다 계획 대비 실제. 지출은 누구 몫 줄로 세고,
 * 공용 몫인 지금 있는 반복의 회차는 고정 줄로, 합계 제외 분류(저축·투자 등)의 지출은 누구 몫과 상관없이
 * 저축·투자 줄로 센다(lineForEntry).
 * 분배는 달마다 따로 남아서, 지난달은 그때의 계획으로 보여 준다.
 * 이번 달은 하루 금액 보기를 켠 줄에 하루에 써도 되는 금액을 덧붙인다.
 */
export function AllocationPanel({
  month,
  currentMonth,
  today,
  entries,
  categories,
  fixedRuleIds,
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
          <p>수입을 공용·개인·고정비·저축·투자로 나눠 예산을 정해 보세요.</p>
          <p>내역의 누구 몫으로 세어, 사람마다 이번 달 예산대로 쓰고 있는지 볼 수 있어요.</p>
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
            예산 시작하기
          </button>
          <p className="inline-error" role="alert">
            {error}
          </p>
        </div>
      )
    }
    return (
      <div className="empty">
        <p>이 달은 예산이 없어요.</p>
      </div>
    )
  }

  const summary = summarizeAllocation(allocation, entries, excludedCategoryIds(categories.values()), fixedRuleIds)
  // 지난달에는 예산도 지출도 없는 사람 줄을 두지 않는다(그 뒤에 더한 사람이 지난달에 0원으로 보이지 않게)
  const rows = summary.rows.filter(
    ({ line, actual, planned }) =>
      month >= currentMonth || !isOwnerLine(line.line) || line.line === SHARED_OWNER || line.amount + actual + planned > 0,
  )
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
          <dt>예산 합계</dt>
          <dd className="amount">{formatWon(summary.allocated)}</dd>
        </div>
        {summary.unallocated >= 0 && (
          <div>
            <dt>여윳돈</dt>
            <dd className="amount">{formatWon(summary.unallocated)}</dd>
          </div>
        )}
      </dl>
      {summary.unallocated < 0 && (
        <p className="allocation-over allocation-overplan">
          예산이 수입보다 {formatWon(-summary.unallocated)} 많아요
        </p>
      )}

      <ol className="allocation-rows">
        {rows.map((row) => (
          <LineRow key={row.line.line} row={row} month={month} today={today} />
        ))}
      </ol>
    </div>
  )
}
