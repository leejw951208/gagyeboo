import {
  SHARED_OWNER,
  endLabel,
  firstOccurrenceAfter,
  formatWon,
  isExcluded,
  monthOf,
  patternOf,
  periodRangeLabel,
  scheduleLabel,
  summarize,
  valuesAt,
  type CategoryMap,
  type IsoDate,
  type MonthEntry,
  type RecurringRule,
  type RuleValues,
  type TransactionType,
} from '@gagyeboo/shared/ledger'
import { useEffect, useId, useRef, useState } from 'react'
import { useRemoveRule } from '../data/queries'
import { fromLiveRule } from '../lib/occurrence'
import { CategoryBadge } from './CategoryBadge'
import { OwnerTag } from './OwnerTag'

interface Props {
  rules: readonly RecurringRule[]
  categories: CategoryMap
  /** 이번 달 내역(예정 포함). 고정 합계를 낸다 */
  monthEntries: readonly MonthEntry[]
  today: IsoDate
  onClose: () => void
  onAdd: () => void
  onEdit: (rule: RecurringRule) => void
}

interface Row {
  rule: RecurringRule
  /** 오늘 이후의 다음 회차. null이면 끝난 반복 */
  next: IsoDate | null
  values: RuleValues
}

/** '12월 25일', 올해가 아니면 '2027년 6월 30일' */
function dateLabel(date: IsoDate, today: IsoDate): string {
  const [y, m, d] = date.split('-').map(Number)
  return date.slice(0, 4) === today.slice(0, 4) ? `${m}월 ${d}일` : `${y}년 ${m}월 ${d}일`
}

/** 반복 항목 목록, 이번 달 고정 수입·지출. 진행 중인 항목은 눌러서 고치고, 끝난 항목은 목록에서 지운다 */
export function RecurringManager({
  rules,
  categories,
  monthEntries,
  today,
  onClose,
  onAdd,
  onEdit,
}: Props) {
  const dialogRef = useRef<HTMLDialogElement>(null)
  const ids = useId()
  const [expandedId, setExpandedId] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const remove = useRemoveRule()

  useEffect(() => {
    const dialog = dialogRef.current
    if (dialog && !dialog.open) dialog.showModal()
  }, [])

  const close = () => dialogRef.current?.close()

  // 저장된 반복 내역(지운 것 제외)과 예정 회차를 함께 센다. 합계 제외 분류는 앱 전체 규칙대로 빠진다.
  // 반복 항목이 지워져 연결만 남은 내역은 반복이 아니라 일반 내역으로 본다
  const ruleIds = new Set(rules.map((r) => r.id))
  const totals = summarize(
    monthEntries.filter((e) => fromLiveRule(e, ruleIds)),
    categories,
  )

  const rows: Row[] = rules.map((rule) => {
    const next = firstOccurrenceAfter(patternOf(rule), today)
    return { rule, next, values: next ? valuesAt(rule, next) : rule.values[rule.values.length - 1] }
  })
  // 진행 중인 항목이 위, 끝난 항목이 아래
  const ordered = [...rows.filter((r) => r.next !== null), ...rows.filter((r) => r.next === null)]
  const groups: { type: TransactionType; label: string; rows: Row[] }[] = [
    { type: 'income', label: '수입', rows: ordered.filter((r) => r.values.type === 'income') },
    { type: 'expense', label: '지출', rows: ordered.filter((r) => r.values.type === 'expense') },
  ]

  function removeRule(rule: RecurringRule) {
    remove.mutate(rule.id, {
      onSuccess: () => {
        setExpandedId(null)
        setError(null)
      },
      onError: (err) => setError(err.message),
    })
  }

  return (
    <dialog
      ref={dialogRef}
      className="sheet"
      aria-labelledby={`${ids}-title`}
      onClose={onClose}
      onClick={(event) => {
        if (event.target === dialogRef.current) close()
      }}
    >
      <div className="sheet-body">
        <header className="sheet-head">
          <h2 id={`${ids}-title`}>자동 기록</h2>
          <button type="button" className="text-button" onClick={close}>
            닫기
          </button>
        </header>

        <section className="summary recurring-summary" aria-label="이번 달 자동 기록 합계">
          <dl className="ledger-sum">
            <div className="sum-row">
              <dt>이번 달 자동 기록 수입</dt>
              <dd className="amount income">{formatWon(totals.income)}</dd>
            </div>
            <div className="sum-row sum-last">
              <dt>이번 달 자동 기록 지출</dt>
              <dd className="amount">{formatWon(totals.expense)}</dd>
            </div>
          </dl>
          <p className="recurring-summary-note">이번 달에 기록됐거나 기록될 자동 기록의 합이에요.</p>
        </section>

        {rules.length === 0 ? (
          <p className="recurring-empty">
            아직 자동 기록이 없어요. 월급이나 관리비처럼 정해진 날 생기는 돈을 등록해 보세요.
          </p>
        ) : (
          groups
            .filter((g) => g.rows.length > 0)
            .map((group) => (
              <section key={group.type} className="recurring-group" aria-label={group.label}>
                <h3>{group.label}</h3>
                <ul className="recurring-list">
                  {group.rows.map(({ rule, next, values }) => {
                    const pattern = patternOf(rule)
                    const ended = next === null
                    const category = categories.get(values.categoryId)
                    const name = category?.name ?? '카테고리 없음'
                    const sub = ended
                      ? [
                          scheduleLabel(pattern),
                          periodRangeLabel(
                            rule.frequency,
                            monthOf(rule.anchorDate),
                            rule.endMonth ?? monthOf(rule.anchorDate),
                          ),
                        ]
                      : [
                          scheduleLabel(pattern),
                          values.memo,
                          `다음 ${dateLabel(next, today)}`,
                          endLabel(pattern),
                        ]
                    const isIncome = values.type === 'income'
                    const expanded = ended && expandedId === rule.id
                    return (
                      <li key={rule.id} className="recurring-item" data-ended={ended}>
                        <button
                          type="button"
                          className="recurring-row"
                          aria-expanded={ended ? expanded : undefined}
                          onClick={() =>
                            ended ? setExpandedId(expanded ? null : rule.id) : onEdit(rule)
                          }
                        >
                          <CategoryBadge category={category} />
                          <span className="recurring-row-main">
                            <span className="recurring-name">{name}</span>
                            <OwnerTag owner={values.owner} />
                            {rule.fixedCost &&
                              values.type === 'expense' &&
                              values.owner === SHARED_OWNER &&
                              !isExcluded(values, categories) && <span className="tag">고정비</span>}
                            {isExcluded(values, categories) && <span className="tag">합계에 안 넣음</span>}
                            {ended && <span className="tag">끝남</span>}
                          </span>
                          <span className="recurring-row-sub">
                            {sub.filter(Boolean).join(' · ')}
                          </span>
                          <span className={`recurring-row-amount amount${isIncome ? ' income' : ''}`}>
                            {isIncome ? '+' : ''}
                            {formatWon(values.amount)}
                          </span>
                        </button>
                        {expanded && (
                          <div className="recurring-ended-panel">
                            <p>목록에서만 지워요. 이미 기록된 내역은 남아요.</p>
                            <button
                              type="button"
                              className="category-action category-action-accent"
                              disabled={remove.isPending}
                              onClick={() => removeRule(rule)}
                            >
                              목록에서 지우기
                            </button>
                          </div>
                        )}
                      </li>
                    )
                  })}
                </ul>
              </section>
            ))
        )}

        <button type="button" className="category-add-open" onClick={onAdd}>
          + 자동 기록 추가
        </button>

        <p className="form-error" role="alert">
          {error}
        </p>
      </div>
    </dialog>
  )
}
