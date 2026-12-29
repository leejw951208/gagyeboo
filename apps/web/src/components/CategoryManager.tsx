import {
  CATEGORY_COLORS,
  CATEGORY_NAME_MAX,
  MAX_AMOUNT,
  categoryLetters,
  categoryStyle,
  formatNumber,
  formatWon,
  moveTotalWarning,
  parseAmountInput,
  shortWon,
  type Category,
  type CategoryColor,
  type CategoryPatch,
  type TransactionType,
} from '@gagyeboo/shared/ledger'
import { useEffect, useId, useRef, useState, type FormEvent, type KeyboardEvent } from 'react'
import {
  useCategoryReferences,
  useCreateCategory,
  useDeleteCategory,
  useUpdateCategory,
} from '../data/queries'
import { CategoryBadge } from './CategoryBadge'
import { CheckIcon, PencilIcon, TrashIcon } from './icons'

interface Props {
  categories: readonly Category[]
  onClose: () => void
}

/** 입력칸에서 Escape를 누르면 시트는 두고 입력만 접는다 */
function onEscape(close: () => void) {
  return (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.key !== 'Escape') return
    event.preventDefault()
    event.stopPropagation()
    close()
  }
}

/** 색 고르기 버튼의 화면 읽기 이름 */
const COLOR_NAMES: Record<CategoryColor, string> = {
  red: '빨강',
  orange: '주황',
  amber: '노랑',
  green: '초록',
  teal: '청록',
  sky: '하늘',
  blue: '파랑',
  indigo: '남색',
  purple: '보라',
  pink: '분홍',
  gray: '회색',
}

interface StylePanelProps {
  category: Category
  /** 저장 중인 값. 누른 자리를 바로 보여 준다 */
  pending: CategoryPatch | null
  onPick: (patch: CategoryPatch) => void
}

/**
 * 분류 표시 글자·색 고르기: 그 줄 아래에 색 11개(통계 막대에 쓴다)와 이름의 글자. 누르면 바로 저장한다.
 * 지금 보이는 모양(고른 값, 없으면 기본 모양)이 눌린 칸이다. '기본 모양으로'는 둘 다 null로 되돌린다
 */
function CategoryStylePanel({ category, pending, onPick }: StylePanelProps) {
  const ids = useId()
  const shown = { ...category, ...pending }
  const style = categoryStyle(shown)
  const isDefault = shown.icon === null && shown.color === null
  // 이미 보이는 모양을 다시 누르면 아무것도 하지 않는다(기본 모양이 고른 값으로 바뀌지 않게)
  const pick = (patch: CategoryPatch) => {
    if (patch.color !== undefined && patch.color === style.color) return
    if (patch.icon !== undefined && patch.icon === style.letter) return
    onPick(patch)
  }

  return (
    <div className="category-style" data-cat-color={style.color}>
      <p className="category-style-label" id={`${ids}-color`}>
        색
      </p>
      <div className="category-style-colors" role="group" aria-labelledby={`${ids}-color`}>
        {CATEGORY_COLORS.map((color) => (
          <button
            key={color}
            type="button"
            className="color-choice"
            data-cat-color={color}
            aria-label={COLOR_NAMES[color]}
            aria-pressed={style.color === color}
            onClick={() => pick({ color })}
          />
        ))}
      </div>
      <p className="category-style-label" id={`${ids}-icon`}>
        표시 글자
      </p>
      <div className="category-style-icons" role="group" aria-labelledby={`${ids}-icon`}>
        {categoryLetters(category.name).map((icon) => (
          <button
            key={icon}
            type="button"
            className="icon-choice"
            aria-pressed={style.letter === icon}
            onClick={() => pick({ icon })}
          >
            {icon}
          </button>
        ))}
      </div>
      <div className="category-style-actions">
        <button
          type="button"
          className="category-action category-action-accent"
          disabled={isDefault}
          onClick={() => onPick({ icon: null, color: null })}
        >
          기본 모양으로
        </button>
      </div>
    </div>
  )
}

interface DeletePanelProps {
  category: Category
  categories: readonly Category[]
  onCancel: () => void
  onDeleted: () => void
  onError: (message: string) => void
}

/**
 * 분류 삭제 확인. 그 분류를 쓰는 내역·반복 항목이 있으면 같은 유형의 다른 분류로 옮긴 뒤 지운다.
 * 기록이 사라지거나 지난 합계가 조용히 바뀌지 않게 하려는 것이다.
 */
function CategoryDeletePanel({
  category,
  categories,
  onCancel,
  onDeleted,
  onError,
}: DeletePanelProps) {
  const ids = useId()
  const references = useCategoryReferences(category.id, true)
  const remove = useDeleteCategory()
  const targets = categories
    .filter((c) => c.type === category.type && c.id !== category.id)
    .sort((a, b) => a.sortOrder - b.sortOrder)
  const [moveTo, setMoveTo] = useState<string | null>(
    () => (targets.find((c) => c.name === '기타') ?? targets[0])?.id ?? null,
  )

  if (!references.data) return null
  // 같은 유형에 다른 분류가 없으면 지울 수 없다(유형마다 하나는 남긴다)
  if (targets.length === 0) {
    return (
      <div className="category-delete">
        <p className="category-delete-warning">카테고리가 하나는 있어야 해요.</p>
        <div className="category-delete-actions">
          <button type="button" className="category-action" onClick={onCancel}>
            닫기
          </button>
        </div>
      </div>
    )
  }
  const { transactions, rules } = references.data
  const used = transactions > 0 || rules > 0
  const target = targets.find((c) => c.id === moveTo)

  const question = !used
    ? '이 카테고리를 지울까요?'
    : transactions > 0 && rules > 0
      ? `이 카테고리의 내역 ${transactions}건과 자동 기록 ${rules}개를 어느 카테고리로 옮길까요?`
      : transactions > 0
        ? `이 카테고리의 내역 ${transactions}건을 어느 카테고리로 옮길까요?`
        : `이 카테고리를 쓰는 자동 기록 ${rules}개를 어느 카테고리로 옮길까요?`

  // 지출 합계 제외 설정이 다르면 지난 달 합계(내역)나 앞으로의 합계(반복 항목)가 바뀐다
  const totalWarning = used && target ? moveTotalWarning(category, target, references.data) : null

  return (
    <div className="category-delete">
      <p className="category-delete-question">{question}</p>
      {used && (
        <fieldset className="chips">
          <legend className="sr-only">옮길 카테고리</legend>
          {targets.map((c) => (
            <label key={c.id} className="chip">
              <input
                type="radio"
                name={`${ids}-move-to`}
                value={c.id}
                checked={moveTo === c.id}
                onChange={() => setMoveTo(c.id)}
              />
              <span>{c.name}</span>
            </label>
          ))}
        </fieldset>
      )}
      {totalWarning && <p className="category-delete-warning">{totalWarning}</p>}
      <div className="category-delete-actions">
        <button
          type="button"
          className="category-delete-confirm"
          disabled={remove.isPending}
          onClick={() =>
            // 휴지통 내역만 있어도 옮겨야 하므로 고른 분류를 늘 함께 보낸다(쓰지 않으면 무시된다)
            remove.mutate(
              { id: category.id, moveTo },
              { onSuccess: onDeleted, onError: (err) => onError(err.message) },
            )
          }
        >
          {used ? '옮기고 삭제' : '삭제'}
        </button>
        <button type="button" className="category-action" onClick={onCancel}>
          취소
        </button>
      </div>
    </div>
  )
}

/**
 * 분류 관리: 추가, 이름 바꾸기, 지출 합계에서 빼기, 월 한도(지출 분류), 아이콘·색 고르기, 삭제.
 * 삭제할 때 그 분류를 쓰는 내역·반복 항목은 같은 유형의 다른 분류로 옮긴다.
 */
export function CategoryManager({ categories, onClose }: Props) {
  const dialogRef = useRef<HTMLDialogElement>(null)
  const editRef = useRef<HTMLInputElement>(null)
  // 줄마다 뱃지·연필·휴지통 버튼. 누른 버튼이나 입력칸이 사라질 때 포커스를 돌려줄 곳이다
  const rowButtons = useRef(new Map<string, HTMLButtonElement>())
  const rowButton = (key: string) => (el: HTMLButtonElement) => {
    rowButtons.current.set(key, el)
    return () => {
      rowButtons.current.delete(key)
    }
  }
  const focusRowButton = (key: string) => rowButtons.current.get(key)?.focus()
  const addRef = useRef<HTMLInputElement>(null)
  const ids = useId()

  const [type, setType] = useState<TransactionType>('expense')
  const [editingId, setEditingId] = useState<string | null>(null)
  // 저장이 끝났을 때 그 줄이 아직 열려 있는지 보려고 최신 값을 둔다
  const editingRef = useRef(editingId)
  const [draftName, setDraftName] = useState('')
  const [draftExclude, setDraftExclude] = useState(false)
  // 고치는 줄의 월 한도(지출 분류만). null이면 한도 없음
  const [draftLimit, setDraftLimit] = useState<number | null>(null)
  const [limitError, setLimitError] = useState<string | null>(null)
  const [adding, setAdding] = useState(false)
  const [newName, setNewName] = useState('')
  // 삭제 확인 패널을 연 분류. 한 번에 한 행만
  const [deletingId, setDeletingId] = useState<string | null>(null)
  // 아이콘·색 고르기를 연 분류. 한 번에 한 행만
  const [stylingId, setStylingId] = useState<string | null>(null)
  // 오류는 누른 자리 바로 아래에 보여 준다. where는 분류 id 또는 'add'(추가 줄)
  const [error, setError] = useState<{ where: string; message: string } | null>(null)
  const errorAt = (where: string) => (error?.where === where ? error.message : null)

  const create = useCreateCategory()
  const update = useUpdateCategory()
  // 아이콘·색은 이름 고치기와 따로 저장한다(저장 중 표시·오류가 섞이지 않게)
  const updateStyle = useUpdateCategory()

  useEffect(() => {
    const dialog = dialogRef.current
    if (dialog && !dialog.open) dialog.showModal()
  }, [])

  useEffect(() => {
    editingRef.current = editingId
    if (editingId) editRef.current?.focus()
  }, [editingId])

  useEffect(() => {
    if (adding) addRef.current?.focus()
  }, [adding])

  const list = categories.filter((c) => c.type === type).sort((a, b) => a.sortOrder - b.sortOrder)

  const close = () => dialogRef.current?.close()

  function changeType(next: TransactionType) {
    setType(next)
    setEditingId(null)
    setDeletingId(null)
    setStylingId(null)
    setAdding(false)
    setError(null)
  }

  /** 고치던 내용은 버리고 닫는다. 입력칸에 있던 포커스는 그 줄 연필로 옮긴다 */
  function closeEdit(id: string) {
    focusRowButton(`${id}:pencil`)
    setEditingId(null)
    setError(null)
    setLimitError(null)
  }

  /** 연필: 열려 있으면 닫고, 아니면 그 줄을 연다. 한 번에 한 줄만 */
  function toggleEdit(category: Category) {
    if (editingId === category.id) {
      closeEdit(category.id)
      return
    }
    setEditingId(category.id)
    setDraftName(category.name)
    setDraftExclude(category.excludeFromTotal)
    setDraftLimit(category.monthlyLimit)
    setLimitError(null)
    setDeletingId(null)
    setStylingId(null)
    setAdding(false)
    setError(null)
  }

  /** 휴지통: 다시 누르면 닫는다 */
  function toggleDelete(id: string) {
    setDeletingId(deletingId === id ? null : id)
    setEditingId(null)
    setStylingId(null)
    setAdding(false)
    setError(null)
  }

  /** 뱃지: 아이콘·색 고르기를 열고 닫는다. 다시 누르면 닫는다 */
  function toggleStyle(id: string) {
    setStylingId(stylingId === id ? null : id)
    setEditingId(null)
    setDeletingId(null)
    setAdding(false)
    setError(null)
  }

  /** 고르기를 닫고 포커스는 그 줄 뱃지로 */
  function closeStyle(id: string) {
    focusRowButton(`${id}:style`)
    setStylingId(null)
  }

  /** 고른 아이콘·색을 바로 저장한다 */
  function saveStyle(category: Category, patch: CategoryPatch) {
    setError(null)
    updateStyle.mutate(
      { id: category.id, patch },
      { onError: (err) => setError({ where: category.id, message: err.message }) },
    )
  }

  /** 그 분류의 저장 중인 아이콘·색 */
  const pendingStyle = (id: string) =>
    updateStyle.isPending && updateStyle.variables?.id === id ? updateStyle.variables.patch : null

  /** 이름·합계 제외·월 한도를 함께 저장한다. 수입 분류에는 합계 제외·한도가 없다 */
  function save(event: FormEvent, category: Category) {
    event.preventDefault()
    if (update.isPending) return
    const patch: CategoryPatch =
      category.type === 'expense'
        ? { name: draftName, excludeFromTotal: draftExclude, monthlyLimit: draftLimit }
        : { name: draftName }
    // 저장하는 사이 다른 줄을 열었으면 그 줄은 건드리지 않는다
    const stillOpen = () => editingRef.current === category.id
    update.mutate(
      { id: category.id, patch },
      {
        onSuccess: () => {
          if (stillOpen()) closeEdit(category.id)
        },
        onError: (err) => {
          setError({ where: category.id, message: err.message })
          if (stillOpen()) editRef.current?.focus()
        },
      },
    )
  }

  /** 지운 줄 대신 옆 줄(아래, 없으면 위) 연필로 포커스를 옮긴다 */
  function afterDelete(category: Category) {
    const index = list.findIndex((c) => c.id === category.id)
    const neighbor = list[index + 1] ?? list[index - 1]
    if (neighbor) focusRowButton(`${neighbor.id}:pencil`)
    setDeletingId(null)
  }

  const deletePanel = (category: Category) =>
    deletingId === category.id && (
      <CategoryDeletePanel
        category={category}
        categories={categories}
        onCancel={() => {
          focusRowButton(`${category.id}:trash`)
          setDeletingId(null)
        }}
        onDeleted={() => afterDelete(category)}
        onError={(message) => setError({ where: category.id, message })}
      />
    )

  function closeAdd() {
    setAdding(false)
    setError(null)
  }

  function add(event: FormEvent) {
    event.preventDefault()
    if (create.isPending) return
    create.mutate(
      { type, name: newName },
      {
        onSuccess: () => {
          setNewName('')
          setAdding(false)
          setError(null)
        },
        onError: (err) => {
          setError({ where: 'add', message: err.message })
          addRef.current?.focus()
        },
      },
    )
  }

  return (
    <dialog
      ref={dialogRef}
      className="sheet"
      aria-labelledby={`${ids}-title`}
      onClose={onClose}
      onClick={(event) => {
        // 바깥(배경)을 누르면 닫는다
        if (event.target === dialogRef.current) close()
      }}
    >
      <div className="sheet-body">
        <header className="sheet-head">
          <h2 id={`${ids}-title`}>카테고리</h2>
          <button type="button" className="text-button" onClick={close}>
            닫기
          </button>
        </header>

        <div className="type-toggle type-toggle-plain" role="radiogroup" aria-label="구분">
          {(['expense', 'income'] as const).map((value) => (
            <label key={value} className="type-option">
              <input
                type="radio"
                name={`${ids}-type`}
                value={value}
                checked={type === value}
                onChange={() => changeType(value)}
              />
              <span>{value === 'expense' ? '지출' : '수입'}</span>
            </label>
          ))}
        </div>

        <ul className="category-list">
          {list.map((category) => {
            const editing = category.id === editingId
            const styling = category.id === stylingId
            const formId = `${ids}-edit-${category.id}`
            const changesTotal =
              editing && category.type === 'expense' && draftExclude !== category.excludeFromTotal
            // 연필 버튼은 늘 같은 자리에 둬서, 열고 닫아도 포커스가 그대로 남게 한다
            return (
              <li
                key={category.id}
                className="category-item"
                // 고치는 줄 안 어디서든(입력칸·칩·저장·연필·고르기) Escape는 시트가 아니라 그 줄만 닫는다
                onKeyDown={
                  editing || styling
                    ? (event) => {
                        if (event.key !== 'Escape') return
                        event.preventDefault()
                        event.stopPropagation()
                        if (editing) closeEdit(category.id)
                        else closeStyle(category.id)
                      }
                    : undefined
                }
              >
                <button
                  ref={rowButton(`${category.id}:style`)}
                  type="button"
                  className="category-badge-button"
                  aria-label={`${category.name} 표시 글자·색 바꾸기`}
                  aria-expanded={styling}
                  onClick={() => toggleStyle(category.id)}
                >
                  <CategoryBadge category={{ ...category, ...pendingStyle(category.id) }} />
                </button>
                {editing ? (
                  <form id={formId} className="category-edit" onSubmit={(e) => save(e, category)}>
                    <input
                      ref={editRef}
                      aria-label={`${category.name} 새 이름`}
                      maxLength={CATEGORY_NAME_MAX}
                      enterKeyHint="done"
                      autoComplete="off"
                      value={draftName}
                      onChange={(e) => setDraftName(e.target.value)}
                    />
                    {category.type === 'expense' && (
                      <button
                        type="button"
                        className="toggle-chip"
                        aria-pressed={draftExclude}
                        onClick={() => setDraftExclude(!draftExclude)}
                      >
                        합계에 넣지 않기
                      </button>
                    )}
                  </form>
                ) : (
                  <>
                    <span className="category-name">{category.name}</span>
                    {category.excludeFromTotal && <span className="tag">합계에 안 넣음</span>}
                    {category.monthlyLimit !== null && (
                      <span className="tag">한도 {shortWon(category.monthlyLimit)}</span>
                    )}
                  </>
                )}
                {editing && (
                  <button
                    type="submit"
                    form={formId}
                    className="row-icon"
                    aria-label="저장"
                    disabled={update.isPending}
                  >
                    <CheckIcon />
                  </button>
                )}
                <button
                  ref={rowButton(`${category.id}:pencil`)}
                  type="button"
                  className="row-icon"
                  aria-label={editing ? `${category.name} 수정 취소` : `${category.name} 수정`}
                  aria-expanded={editing}
                  onClick={() => toggleEdit(category)}
                >
                  <PencilIcon />
                </button>
                {!editing && (
                  <button
                    ref={rowButton(`${category.id}:trash`)}
                    type="button"
                    className="row-icon row-icon-danger"
                    aria-label={`${category.name} 삭제`}
                    aria-expanded={deletingId === category.id}
                    onClick={() => toggleDelete(category.id)}
                  >
                    <TrashIcon />
                  </button>
                )}
                {editing && category.type === 'expense' && (
                  <label className="category-limit">
                    <span>월 한도</span>
                    {/* 입력칸은 줄 아래에 두되 이름 고치기와 같은 폼으로 저장한다(엔터로도 저장) */}
                    <input
                      form={formId}
                      inputMode="numeric"
                      enterKeyHint="done"
                      autoComplete="off"
                      aria-label={`${category.name} 월 한도`}
                      placeholder="비우면 한도 없음"
                      value={draftLimit === null ? '' : formatNumber(draftLimit)}
                      onChange={(event) => {
                        const next = parseAmountInput(event.target.value)
                        if (next === undefined) {
                          setLimitError(`금액은 ${formatWon(MAX_AMOUNT)}까지 입력할 수 있어요.`)
                          return
                        }
                        setLimitError(null)
                        // 0원은 한도가 아니라 비운 것으로 본다
                        setDraftLimit(next === 0 ? null : next)
                      }}
                    />
                    <span>원</span>
                  </label>
                )}
                {changesTotal && (
                  <p className="category-note">저장하면 지난 달 합계도 바뀌어요.</p>
                )}
                {styling && (
                  <CategoryStylePanel
                    category={category}
                    pending={pendingStyle(category.id)}
                    onPick={(patch) => saveStyle(category, patch)}
                  />
                )}
                {deletePanel(category)}
                <p className="inline-error category-row-error" role="alert">
                  {(editing && limitError) || errorAt(category.id)}
                </p>
              </li>
            )
          })}
        </ul>

        {adding ? (
          <form className="category-add" onSubmit={add}>
            <div className="category-add-row">
              <input
                ref={addRef}
                aria-label="새 카테고리 이름"
                maxLength={CATEGORY_NAME_MAX}
                placeholder="예: 커피"
                enterKeyHint="done"
                autoComplete="off"
                value={newName}
                onChange={(e) => setNewName(e.target.value)}
                onKeyDown={onEscape(closeAdd)}
              />
              <button type="submit" disabled={create.isPending}>
                추가
              </button>
            </div>
            <p className="category-add-hint">
              {type === 'expense' ? '지출' : '수입'} 카테고리로 추가돼요
            </p>
            <p className="inline-error" role="alert">
              {errorAt('add')}
            </p>
          </form>
        ) : (
          <button
            type="button"
            className="category-add-open"
            onClick={() => {
              setAdding(true)
              setEditingId(null)
              setDeletingId(null)
              setStylingId(null)
              setError(null)
            }}
          >
            + 카테고리 추가
          </button>
        )}
      </div>
    </dialog>
  )
}
