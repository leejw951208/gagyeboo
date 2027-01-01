import {
  MAX_AMOUNT,
  allocationLineLabel,
  formatNumber,
  formatWon,
  isOwnerLine,
  monthLabel,
  parseAmountInput,
  type Allocation,
  type AllocationLine,
  type AllocationLineKey,
  type IsoDate,
  type YearMonth,
} from '@gagyeboo/shared/ledger'
import { useEffect, useId, useRef, useState } from 'react'
import { usePeople, useSaveAllocation } from '../data/queries'

interface Props {
  /** 보고 있는 달. 저장하면 이 달부터 적용된다 */
  month: YearMonth
  /** 보고 있는 달의 분배 */
  allocation: Allocation
  /** 지난달이면 읽기 전용 */
  readOnly: boolean
  today: IsoDate
  onClose: () => void
}

/** 저장할 모양. 공용·사람 줄은 하루 금액 보기를 늘 값으로 담고, 고정·저축·투자 줄은 칸 없이 보낸다 */
const toInput = ({ line, amount, daily }: AllocationLine): AllocationLine =>
  isOwnerLine(line) ? { line, amount, daily: daily === true } : { line, amount }

const snapshot = (lines: readonly AllocationLine[]) => JSON.stringify(lines.map(toInput))

/**
 * 분배 설정: 공용·사람·고정·저축·투자 줄의 계획 금액과, 공용·사람 줄의 하루 금액 보기를 고친다.
 * 줄은 사람 목록을 따르고 여기서 더하거나 지우지 않는다. 모든 변경은 임시로 두었다가 `저장` 한 번에 보고 있는 달부터 적용한다.
 * 따로 정해 둔 뒤 달과 지난달 분배는 그대로 남는다.
 */
export function AllocationSettings({ month, allocation, readOnly, today, onClose }: Props) {
  const dialogRef = useRef<HTMLDialogElement>(null)
  const ids = useId()
  const save = useSaveAllocation()
  const people = usePeople()

  const [initial] = useState(() => snapshot(allocation.lines))
  const [lines, setLines] = useState<AllocationLine[]>(() => allocation.lines.map(toInput))
  const [amountError, setAmountError] = useState<{ line: AllocationLineKey; message: string } | null>(
    null,
  )
  const [error, setError] = useState<string | null>(null)
  const [confirmingDiscard, setConfirmingDiscard] = useState(false)
  const keepEditingRef = useRef<HTMLButtonElement>(null)

  useEffect(() => {
    const dialog = dialogRef.current
    if (dialog && !dialog.open) dialog.showModal()
  }, [])

  // 버릴지 묻는 칸은 시트 맨 아래라, 긴 시트에서도 보이게 그 칸으로 스크롤하고 포커스를 옮긴다
  useEffect(() => {
    if (confirmingDiscard) keepEditingRef.current?.focus()
  }, [confirmingDiscard])
  const dirty = snapshot(lines) !== initial
  const total = lines.reduce((sum, l) => sum + l.amount, 0)

  const close = () => dialogRef.current?.close()

  /** 바뀐 게 있으면 버릴지 먼저 묻는다 */
  function requestClose() {
    if (dirty && !readOnly) setConfirmingDiscard(true)
    else close()
  }

  function update(line: AllocationLineKey, change: Partial<AllocationLine>) {
    setLines((prev) => prev.map((l) => (l.line === line ? { ...l, ...change } : l)))
  }

  function submit() {
    if (save.isPending) return
    save.mutate(
      { month, lines: lines.map(toInput), today },
      { onSuccess: close, onError: (err) => setError(err.message) },
    )
  }

  return (
    <dialog
      ref={dialogRef}
      className="sheet"
      aria-labelledby={`${ids}-title`}
      onClose={onClose}
      onCancel={(event) => {
        if (dirty && !readOnly) {
          event.preventDefault()
          setConfirmingDiscard(true)
        }
      }}
      onClick={(event) => {
        if (event.target === dialogRef.current) requestClose()
      }}
    >
      <div className="sheet-body">
        <header className="sheet-head">
          <h2 id={`${ids}-title`}>{monthLabel(month)} 예산 정하기</h2>
          <button type="button" className="text-button" onClick={requestClose}>
            닫기
          </button>
        </header>
        <p className="alloc-intro">
          실제 쓴 돈은 내역의 누구 몫으로 세요. '고정비로 세기'를 켠 공용 자동 기록은 고정비로, 저축·투자 카테고리는 저축·투자로 세요.
        </p>
        {readOnly && <p className="alloc-readonly">지난달 예산은 바꿀 수 없어요</p>}

        <ul className="alloc-groups">
          {lines.map((l) => {
            const label = allocationLineLabel(l.line, people)
            return (
              <li key={l.line} className="alloc-group">
                <div className="category-item alloc-group-head">
                  <span className="category-name">{label}</span>
                </div>

                <div className="alloc-amount-line">
                  <label className="alloc-amount">
                    <span>예산</span>
                    <input
                      inputMode="numeric"
                      autoComplete="off"
                      aria-label={`${label} 예산 금액`}
                      placeholder="0"
                      readOnly={readOnly}
                      value={l.amount === 0 ? '' : formatNumber(l.amount)}
                      onChange={(event) => {
                        const next = parseAmountInput(event.target.value)
                        if (next === undefined) {
                          setAmountError({
                            line: l.line,
                            message: `금액은 ${formatWon(MAX_AMOUNT)}까지 입력할 수 있어요.`,
                          })
                          return
                        }
                        setAmountError(null)
                        update(l.line, { amount: next ?? 0 })
                      }}
                    />
                    <span>원</span>
                  </label>
                  {/* 하루 금액 보기는 공용·사람 줄만. 고정·저축·투자 줄에는 없다 */}
                  {isOwnerLine(l.line) && (
                    <button
                      type="button"
                      className="toggle-chip"
                      aria-pressed={l.daily === true}
                      aria-label={`${label} 하루 금액 보기`}
                      disabled={readOnly}
                      onClick={() => update(l.line, { daily: !l.daily })}
                    >
                      하루 금액 보기
                    </button>
                  )}
                </div>
                {amountError?.line === l.line && (
                  <p className="inline-error" role="alert">
                    {amountError.message}
                  </p>
                )}
              </li>
            )
          })}
        </ul>

        <p className="alloc-total">
          예산 합계 <span className="amount">{formatWon(total)}</span>
        </p>

        {!readOnly &&
          (confirmingDiscard ? (
            <div className="alloc-discard" role="alertdialog" aria-label="저장하지 않은 변경">
              <p>저장하지 않은 변경을 버릴까요?</p>
              <div className="sheet-actions">
                <button type="button" className="danger-button" onClick={close}>
                  버리기
                </button>
                <button
                  ref={keepEditingRef}
                  type="button"
                  className="secondary-button"
                  onClick={() => setConfirmingDiscard(false)}
                >
                  계속 고치기
                </button>
              </div>
            </div>
          ) : (
            <>
              <p className="alloc-apply-note">
                {monthLabel(month)}부터 적용돼요. 따로 정해 둔 뒤 달은 그대로예요.
              </p>
              <p className="inline-error" role="alert">
                {error}
              </p>
              <div className="sheet-actions">
                <button
                  type="button"
                  className="primary-button"
                  disabled={save.isPending}
                  onClick={submit}
                >
                  저장
                </button>
              </div>
            </>
          ))}
      </div>
    </dialog>
  )
}
