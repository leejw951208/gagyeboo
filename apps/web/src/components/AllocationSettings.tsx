import {
  ALLOCATION_OWNERS,
  CATEGORY_NAME_MAX,
  MAX_AMOUNT,
  OWNER_LABELS,
  formatNumber,
  formatWon,
  parseAmountInput,
  showsDaily,
  type Allocation,
  type AllocationGroupInput,
  type AllocationOwner,
  type Category,
  type IsoDate,
} from '@gagyeboo/shared/ledger'
import { useEffect, useId, useRef, useState, type FormEvent, type KeyboardEvent } from 'react'
import { useSaveAllocation } from '../data/queries'
import { CheckIcon, PencilIcon, TrashIcon } from './icons'

interface Props {
  /** 보고 있는 달의 분배 */
  allocation: Allocation
  categories: readonly Category[]
  /** 지난달이면 읽기 전용 */
  readOnly: boolean
  today: IsoDate
  onClose: () => void
}

/** 시트 안에서만 쓰는 임시 항목. 새 항목은 id가 null이고 key로 구분한다 */
interface DraftGroup {
  key: string
  id: string | null
  name: string
  amount: number
  categoryIds: string[]
  /** 하루 금액 보기. 값이 없던 예전 항목은 보이는 그대로(생활비만 켜짐)로 시작한다 */
  daily: boolean
  /** 누구 몫 항목(진우·이서). null이면 없음(분류로 센다) */
  owner: AllocationOwner | null
}

/** 칩을 눌러 옮길 곳을 고르는 중인 분류. from은 지금 묶인 항목 key(묶지 않았으면 null) */
interface Picking {
  categoryId: string
  from: string | null
}

/** 누구 몫 고르기의 선택지. 없음이 먼저이고 공용은 없다(공용 지출은 분류로 센다) */
const OWNER_CHOICES: { value: AllocationOwner | null; label: string }[] = [
  { value: null, label: '없음' },
  ...ALLOCATION_OWNERS.map((owner) => ({ value: owner, label: OWNER_LABELS[owner] })),
]

/** 지금 없는 분류(옛 앱 버전에서 지운 분류 등)는 빼고 시작한다. 남기면 빈 칩이 생기고 저장이 막힌다 */
const toDraft = (allocation: Allocation, expenseIds: ReadonlySet<string>): DraftGroup[] =>
  allocation.groups.map((g) => ({
    key: g.id,
    ...g,
    categoryIds: g.categoryIds.filter((id) => expenseIds.has(id)),
    daily: showsDaily(g),
    owner: g.owner ?? null,
  }))

/** 저장할 모양. 하루 금액 보기는 늘 값을 담아 보내고, 누구 몫은 고른 항목만 담는다 */
const toInput = ({ id, name, amount, categoryIds, daily, owner }: DraftGroup): AllocationGroupInput => ({
  id,
  name,
  amount,
  categoryIds,
  daily,
  ...(owner ? { owner } : {}),
})

const snapshot = (groups: readonly DraftGroup[]) => JSON.stringify(groups.map(toInput))

/**
 * 분배 설정: 항목 이름·계획 금액·하루 금액 보기·누구 몫·묶은 분류를 고친다. 모든 변경은 임시로 두었다가
 * `저장` 한 번에 이번 달부터 적용한다. 지난달 분배는 그대로 남는다.
 */
export function AllocationSettings({ allocation, categories, readOnly, today, onClose }: Props) {
  const dialogRef = useRef<HTMLDialogElement>(null)
  const nameRef = useRef<HTMLInputElement>(null)
  const ids = useId()
  const save = useSaveAllocation()

  const expenses = categories
    .filter((c) => c.type === 'expense')
    .sort((a, b) => a.sortOrder - b.sortOrder)
  const [initialDraft] = useState(() => toDraft(allocation, new Set(expenses.map((c) => c.id))))
  const [initial] = useState(() => snapshot(initialDraft))
  const [groups, setGroups] = useState<DraftGroup[]>(initialDraft)
  const [editingKey, setEditingKey] = useState<string | null>(null)
  const [draftName, setDraftName] = useState('')
  const [picking, setPicking] = useState<Picking | null>(null)
  const [amountError, setAmountError] = useState<{ key: string; message: string } | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [confirmingDiscard, setConfirmingDiscard] = useState(false)
  const newKeys = useRef(0)
  const keepEditingRef = useRef<HTMLButtonElement>(null)

  useEffect(() => {
    const dialog = dialogRef.current
    if (dialog && !dialog.open) dialog.showModal()
  }, [])

  useEffect(() => {
    if (editingKey) nameRef.current?.focus()
  }, [editingKey])

  // 버릴지 묻는 칸은 시트 맨 아래라, 긴 시트에서도 보이게 그 칸으로 스크롤하고 포커스를 옮긴다
  useEffect(() => {
    if (confirmingDiscard) keepEditingRef.current?.focus()
  }, [confirmingDiscard])
  const nameOf = new Map(expenses.map((c) => [c.id, c.name]))
  const bound = new Set(groups.flatMap((g) => g.categoryIds))
  const unmapped = expenses.filter((c) => !bound.has(c.id))
  // 이름을 고치는 중이면 그 이름까지 바뀐 것으로 본다
  const current = groups.map((g) => (g.key === editingKey ? { ...g, name: draftName } : g))
  const dirty = snapshot(current) !== initial
  const total = groups.reduce((sum, g) => sum + g.amount, 0)

  const close = () => dialogRef.current?.close()

  /** 바뀐 게 있으면 버릴지 먼저 묻는다 */
  function requestClose() {
    if (dirty && !readOnly) setConfirmingDiscard(true)
    else close()
  }

  function update(key: string, change: Partial<DraftGroup>) {
    setGroups((prev) => prev.map((g) => (g.key === key ? { ...g, ...change } : g)))
  }

  function startEdit(group: DraftGroup) {
    // 고치던 이름은 버리지 않고 반영한 뒤 다른 줄로 옮긴다(저장 버튼과 같은 기준)
    closeEdit(true)
    setEditingKey(group.key)
    setDraftName(group.name)
    setPicking(null)
  }

  /** 이름 고치기를 닫는다. 아무것도 넣지 않은 새 항목은 없던 일로 한다 */
  function closeEdit(apply: boolean) {
    const key = editingKey
    if (!key) return
    const group = groups.find((g) => g.key === key)
    const name = apply ? draftName.trim() : (group?.name ?? '')
    const untouched =
      group &&
      group.amount === 0 &&
      group.categoryIds.length === 0 &&
      !group.daily &&
      group.owner === null
    if (group && group.id === null && name === '' && untouched) {
      setGroups((prev) => prev.filter((g) => g.key !== key))
    } else if (apply) {
      update(key, { name })
    }
    setEditingKey(null)
  }

  function commitName(event: FormEvent) {
    event.preventDefault()
    closeEdit(true)
  }

  function onNameKey(event: KeyboardEvent<HTMLInputElement>) {
    if (event.key !== 'Escape') return
    // 시트 전체가 아니라 이름 고치기만 닫는다
    event.preventDefault()
    event.stopPropagation()
    closeEdit(false)
  }

  function addGroup() {
    closeEdit(true)
    newKeys.current += 1
    const key = `new-${newKeys.current}`
    setGroups((prev) => [
      ...prev,
      { key, id: null, name: '', amount: 0, categoryIds: [], daily: false, owner: null },
    ])
    setEditingKey(key)
    setDraftName('')
    setPicking(null)
  }

  /** 항목을 지우면 묶여 있던 분류는 '묶지 않은 분류'로 내려온다 */
  function removeGroup(key: string) {
    setGroups((prev) => prev.filter((g) => g.key !== key))
    if (picking?.from === key) setPicking(null)
  }

  /**
   * 누구 몫을 고른다. 진우·이서를 고르면 그 사람 몫 지출이 분류와 상관없이(합계 제외 분류는 빼고) 이 항목으로 들어가므로,
   * 묶여 있던 분류는 '묶지 않은 분류'로 내려온다
   */
  function setOwner(key: string, owner: AllocationOwner | null) {
    update(key, owner ? { owner, categoryIds: [] } : { owner })
    if (picking?.from === key) setPicking(null)
  }

  function togglePick(categoryId: string, from: string | null) {
    setPicking((prev) => (prev?.categoryId === categoryId ? null : { categoryId, from }))
  }

  /** 분류를 다른 항목으로 옮기거나(to = key) 묶음을 푼다(to = null) */
  function moveCategory(categoryId: string, to: string | null) {
    setGroups((prev) =>
      prev.map((g) => {
        const without = g.categoryIds.filter((id) => id !== categoryId)
        return { ...g, categoryIds: g.key === to ? [...without, categoryId] : without }
      }),
    )
    setPicking(null)
  }

  function submit() {
    if (save.isPending) return
    save.mutate(
      { groups: current.map(toInput), today },
      { onSuccess: close, onError: (err) => setError(err.message) },
    )
  }

  const picker = (from: string | null) => {
    if (!picking || picking.from !== from) return null
    // 누구 몫 항목에는 분류를 묶지 않는다
    const targets = groups.filter((g) => g.key !== from && g.owner === null)
    return (
      <div className="alloc-picker">
        <p>{nameOf.get(picking.categoryId)} 분류를 어디로 옮길까요?</p>
        <div className="alloc-chips">
          {targets.map((g) => (
            <button
              key={g.key}
              type="button"
              className="alloc-chip"
              onClick={() => moveCategory(picking.categoryId, g.key)}
            >
              {g.name || '새 항목'}
            </button>
          ))}
          {from !== null && (
            <button
              type="button"
              className="alloc-chip alloc-chip-plain"
              onClick={() => moveCategory(picking.categoryId, null)}
            >
              묶지 않음
            </button>
          )}
        </div>
      </div>
    )
  }

  // 읽기 전용(지난달)에서는 묶음을 또렷하게 보여 주려고 버튼 대신 글자로 둔다
  const chip = (categoryId: string, from: string | null) =>
    readOnly ? (
      <span key={categoryId} className="alloc-chip">
        {nameOf.get(categoryId)}
      </span>
    ) : (
      <button
        key={categoryId}
        type="button"
        className="alloc-chip"
        aria-expanded={picking?.categoryId === categoryId}
        onClick={() => togglePick(categoryId, from)}
      >
        {nameOf.get(categoryId)}
      </button>
    )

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
          <h2 id={`${ids}-title`}>분배 설정</h2>
          <button type="button" className="text-button" onClick={requestClose}>
            닫기
          </button>
        </header>
        {readOnly && <p className="alloc-readonly">지난달 분배는 바꿀 수 없어요</p>}

        <ul className="alloc-groups">
          {groups.map((group) => {
            const editing = group.key === editingKey
            const formId = `${ids}-name-${group.key}`
            const label = group.name || '새 항목'
            return (
              <li key={group.key} className="alloc-group">
                <div className="category-item alloc-group-head">
                  {editing ? (
                    <form id={formId} className="category-edit" onSubmit={commitName}>
                      <input
                        ref={nameRef}
                        aria-label="항목 이름"
                        placeholder="예: 여행"
                        maxLength={CATEGORY_NAME_MAX}
                        enterKeyHint="done"
                        autoComplete="off"
                        value={draftName}
                        onChange={(e) => setDraftName(e.target.value)}
                        onKeyDown={onNameKey}
                      />
                    </form>
                  ) : (
                    <span className="category-name">{label}</span>
                  )}
                  {editing && (
                    <button type="submit" form={formId} className="row-icon" aria-label="이름 저장">
                      <CheckIcon />
                    </button>
                  )}
                  {!readOnly && (
                    <button
                      type="button"
                      className="row-icon"
                      aria-label={editing ? `${label} 이름 수정 취소` : `${label} 이름 수정`}
                      aria-expanded={editing}
                      onClick={() => (editing ? closeEdit(false) : startEdit(group))}
                    >
                      <PencilIcon />
                    </button>
                  )}
                  {!editing && !readOnly && (
                    <button
                      type="button"
                      className="row-icon row-icon-danger"
                      aria-label={`${label} 삭제`}
                      onClick={() => removeGroup(group.key)}
                    >
                      <TrashIcon />
                    </button>
                  )}
                </div>

                <div className="alloc-amount-line">
                  <label className="alloc-amount">
                    <span>계획</span>
                    <input
                      inputMode="numeric"
                      autoComplete="off"
                      aria-label={`${label} 계획 금액`}
                      placeholder="0"
                      readOnly={readOnly}
                      value={group.amount === 0 ? '' : formatNumber(group.amount)}
                      onChange={(event) => {
                        const next = parseAmountInput(event.target.value)
                        if (next === undefined) {
                          setAmountError({
                            key: group.key,
                            message: `금액은 ${formatWon(MAX_AMOUNT)}까지 입력할 수 있어요.`,
                          })
                          return
                        }
                        setAmountError(null)
                        update(group.key, { amount: next ?? 0 })
                      }}
                    />
                    <span>원</span>
                  </label>
                  <button
                    type="button"
                    className="toggle-chip"
                    aria-pressed={group.daily}
                    aria-label={`${label} 하루 금액 보기`}
                    disabled={readOnly}
                    onClick={() => update(group.key, { daily: !group.daily })}
                  >
                    하루 금액 보기
                  </button>
                </div>
                {amountError?.key === group.key && (
                  <p className="inline-error" role="alert">
                    {amountError.message}
                  </p>
                )}

                <div className="alloc-owner-line">
                  <span className="alloc-owner-label" aria-hidden="true">
                    누구 몫
                  </span>
                  <div
                    className="owner-toggle alloc-owner-toggle"
                    role="radiogroup"
                    aria-label={`${label} 누구 몫`}
                  >
                    {OWNER_CHOICES.map((choice) => {
                      // 한 사람의 항목은 하나만: 다른 항목이 이미 고른 사람은 고를 수 없다
                      const taken =
                        choice.value !== null &&
                        groups.some((g) => g.key !== group.key && g.owner === choice.value)
                      return (
                        <label key={choice.label} className="owner-option">
                          <input
                            type="radio"
                            name={`${ids}-owner-${group.key}`}
                            checked={group.owner === choice.value}
                            disabled={readOnly || taken}
                            onChange={() => setOwner(group.key, choice.value)}
                          />
                          <span>{choice.label}</span>
                        </label>
                      )
                    })}
                  </div>
                </div>

                {group.owner ? (
                  <p className="alloc-owner-note">
                    {`${OWNER_LABELS[group.owner]} 몫으로 적은 지출은 분류와 상관없이 이 항목으로 들어가요. 합계 제외 분류(저축 등)는 분류대로 들어가요.`}
                  </p>
                ) : (
                  <div className="alloc-chips">
                    {group.categoryIds.length > 0 ? (
                      group.categoryIds.map((id) => chip(id, group.key))
                    ) : (
                      <span className="alloc-chips-empty">묶인 분류 없음</span>
                    )}
                  </div>
                )}
                {picker(group.key)}
              </li>
            )
          })}
        </ul>

        {!readOnly && (
          <button type="button" className="category-add-open" onClick={addGroup}>
            + 항목 추가
          </button>
        )}

        <section className="alloc-unmapped-section" aria-label="묶지 않은 분류">
          <h3>묶지 않은 분류</h3>
          <div className="alloc-chips">
            {unmapped.length > 0 ? (
              unmapped.map((c) => chip(c.id, null))
            ) : (
              <span className="alloc-chips-empty">모든 지출 분류가 묶여 있어요</span>
            )}
          </div>
          {picker(null)}
        </section>

        <p className="alloc-total">
          계획 합계 <span className="amount">{formatWon(total)}</span>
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
              <p className="alloc-apply-note">이번 달부터 적용돼요. 지난달 분배는 그대로예요.</p>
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
