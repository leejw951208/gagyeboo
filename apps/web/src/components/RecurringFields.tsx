import {
  scheduleLabel,
  type Frequency,
  type IsoDate,
  type YearMonth,
} from '@gagyeboo/shared/ledger'
import { useId } from 'react'
import { recurringNote } from '../lib/recurringNote'

/** 반복 칸에서 고르는 주기. 매월 말일은 저장할 때 매월 + monthEnd */
export type ScheduleChoice = 'monthly' | 'monthEnd' | 'yearly'

const CHOICES: { value: ScheduleChoice; label: string }[] = [
  { value: 'monthly', label: '매월' },
  { value: 'monthEnd', label: '매월 말일' },
  { value: 'yearly', label: '매년' },
]

interface Props {
  /** new: 새 내역(스위치로 켜고 끔, 주기 선택) / rule: 반복 항목 고치기(항상 켜짐, 주기·날짜 읽기 전용) */
  mode: 'new' | 'rule'
  /** 이미 적은 내역을 반복으로 바꾸는 중. 그 내역은 이미 기록돼 있어 지난 회차 수에서 뺀다 */
  existing?: boolean
  enabled: boolean
  onEnabledChange: (enabled: boolean) => void
  frequency: Frequency
  /** 매월 말일 반복 */
  monthEnd: boolean
  onScheduleChange: (choice: ScheduleChoice) => void
  /** 첫 회차(기준) 날짜. 날짜 칸이 비어 있거나 잘못되면 null(반복 일정을 정할 수 없다는 안내만 보인다) */
  anchorDate: IsoDate | null
  today: IsoDate
  endMonth: YearMonth | null
  onEndMonthChange: (endMonth: YearMonth | null) => void
  /** 고를 수 있는 가장 이른 종료 달 */
  minEndMonth: YearMonth
  /** 고정비로 세기 체크. 고정비가 될 수 없는 내용(수입·개인 몫·합계 제외)이면 null이고 칸을 숨긴다 */
  fixedCost: boolean | null
  onFixedCostChange: (fixedCost: boolean) => void
  /** 저장하면 바로 기록될 지난 회차 수(첫 회차 포함) */
  pastCount: number
  /** 첫 날짜가 너무 이를 때 미리 보여 줄 오류 */
  dateError?: string | null
}

const YEARS_AHEAD = 10
const pad2 = (n: number) => String(n).padStart(2, '0')

/** 기록 화면의 '반복' 칸. 꺼져 있으면 한 줄만 보인다 */
export function RecurringFields({
  mode,
  existing = false,
  enabled,
  onEnabledChange,
  frequency,
  monthEnd,
  onScheduleChange,
  anchorDate,
  today,
  endMonth,
  onEndMonthChange,
  minEndMonth,
  fixedCost,
  onFixedCostChange,
  pastCount,
  dateError = null,
}: Props) {
  const ids = useId()
  const open = mode === 'rule' || enabled
  const anchor = anchorDate ?? today
  const anchorDay = Number(anchor.slice(8, 10))
  const anchorMonth = anchor.slice(5, 7)
  const minYear = Number(minEndMonth.slice(0, 4))
  const minMonth = Number(minEndMonth.slice(5, 7))
  const endYear = endMonth === null ? null : Number(endMonth.slice(0, 4))
  const endMonthNumber = endMonth === null ? null : Number(endMonth.slice(5, 7))
  const years = Array.from({ length: YEARS_AHEAD + 1 }, (_, i) => minYear + i)

  function chooseYear(value: string) {
    if (value === '') return onEndMonthChange(null)
    const year = Number(value)
    if (frequency === 'yearly') return onEndMonthChange(`${year}-${anchorMonth}`)
    const month = Math.max(endMonthNumber ?? 12, year === minYear ? minMonth : 1)
    onEndMonthChange(`${year}-${pad2(month)}`)
  }

  const hint = `${scheduleLabel({ frequency, anchorDate: anchor, endMonth, monthEnd })}에 기록돼요${
    frequency === 'monthly' && !monthEnd && anchorDay >= 29 ? ' · 없는 달은 말일에 기록돼요' : ''
  }`
  const choice: ScheduleChoice = frequency === 'yearly' ? 'yearly' : monthEnd ? 'monthEnd' : 'monthly'

  const note =
    anchorDate === null ? null : recurringNote({ existing, anchorDate, today, pastCount })

  return (
    <section className="recurring" aria-label="자동 기록">
      {mode === 'new' ? (
        <button
          type="button"
          role="switch"
          className="switch recurring-switch"
          aria-checked={enabled}
          onClick={() => onEnabledChange(!enabled)}
        >
          <span className="recurring-title">자동 기록</span>
          <span className="switch-track" aria-hidden="true" />
        </button>
      ) : (
        <p className="recurring-title">자동 기록</p>
      )}

      {open && anchorDate === null && (
        <div className="recurring-body">
          <p className="recurring-note">날짜를 고르면 자동 기록 일정을 정할 수 있어요</p>
        </div>
      )}

      {open && anchorDate !== null && (
        <div className="recurring-body">
          {mode === 'new' && (
            <div className="type-toggle recurring-frequency" role="radiogroup" aria-label="기록 주기">
              {CHOICES.map(({ value, label }) => (
                <label key={value} className="type-option">
                  <input
                    type="radio"
                    name={`${ids}-frequency`}
                    value={value}
                    checked={choice === value}
                    onChange={() => onScheduleChange(value)}
                  />
                  <span>{label}</span>
                </label>
              ))}
            </div>
          )}

          <p className="recurring-hint">{hint}</p>

          <div className="recurring-end">
            <span className="field-label">종료 (선택)</span>
            <div className="recurring-end-selects">
              <select
                aria-label="종료 연도"
                value={endYear ?? ''}
                onChange={(e) => chooseYear(e.target.value)}
              >
                <option value="">없음(계속)</option>
                {years.map((year) => (
                  <option key={year} value={year}>
                    {year}년
                  </option>
                ))}
              </select>
              {frequency === 'monthly' && (
                // 연도를 고르기 전에도 월 칸을 보여 월까지 정할 수 있다는 걸 알린다. 연도를 고르면 켜진다
                <select
                  aria-label="종료 월"
                  value={endMonthNumber ?? ''}
                  disabled={endYear === null}
                  onChange={(e) => {
                    if (endYear !== null) onEndMonthChange(`${endYear}-${pad2(Number(e.target.value))}`)
                  }}
                >
                  {endYear === null && <option value="">월</option>}
                  {Array.from({ length: 12 }, (_, i) => i + 1).map((month) => (
                    <option key={month} value={month} disabled={endYear === minYear && month < minMonth}>
                      {month}월
                    </option>
                  ))}
                </select>
              )}
            </div>
          </div>

          {fixedCost !== null && (
            <div className="exclude-check">
              <label>
                <input
                  type="checkbox"
                  checked={fixedCost}
                  onChange={(e) => onFixedCostChange(e.target.checked)}
                />
                <span>고정비로 세기</span>
              </label>
            </div>
          )}

          {dateError && (
            <p className="inline-error" role="alert">
              {dateError}
            </p>
          )}
          {note && <p className="recurring-note">{note}</p>}
        </div>
      )}
    </section>
  )
}
