import { useEffect, useId, useRef, useState, type FormEvent, type KeyboardEvent } from 'react'
import { CATEGORY_NAME_MAX } from '../data/localLedger'
import {
  useCategoryReferences,
  useCreateCategory,
  useDeleteCategory,
  useUpdateCategory,
} from '../data/queries'
import type { Category, CategoryPatch, TransactionType } from '../data/types'
import { moveTotalWarning } from '../lib/ledger'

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

interface DeletePanelProps {
  category: Category
  categories: readonly Category[]
  onCancel: () => void
  onError: (message: string) => void
}

/**
 * 분류 삭제 확인. 그 분류를 쓰는 내역·반복 항목이 있으면 같은 유형의 다른 분류로 옮긴 뒤 지운다.
 * 기록이 사라지거나 지난 합계가 조용히 바뀌지 않게 하려는 것이다.
 */
function CategoryDeletePanel({ category, categories, onCancel, onError }: DeletePanelProps) {
  const ids = useId()
  const references = useCategoryReferences(category.id, true)
  const remove = useDeleteCategory()
  const targets = categories
    .filter((c) => c.type === category.type && !c.hidden && c.id !== category.id)
    .sort((a, b) => a.sortOrder - b.sortOrder)
  const [moveTo, setMoveTo] = useState<string | null>(
    () => (targets.find((c) => c.name === '기타') ?? targets[0])?.id ?? null,
  )

  if (!references.data) return null
  // 같은 유형에 보이는 다른 분류가 없으면 지울 수 없다(유형마다 하나는 남긴다)
  if (targets.length === 0) {
    return (
      <div className="category-delete">
        <p className="category-delete-warning">보이는 분류가 하나는 있어야 해요.</p>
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
    ? '이 분류를 지울까요?'
    : transactions > 0 && rules > 0
      ? `이 분류의 내역 ${transactions}건과 반복 항목 ${rules}개를 어느 분류로 옮길까요?`
      : transactions > 0
        ? `이 분류의 내역 ${transactions}건을 어느 분류로 옮길까요?`
        : `이 분류를 쓰는 반복 항목 ${rules}개를 어느 분류로 옮길까요?`

  // 지출 합계 제외 설정이 다르면 지난 달 합계(내역)나 앞으로의 합계(반복 항목)가 바뀐다
  const totalWarning = used && target ? moveTotalWarning(category, target, references.data) : null

  return (
    <div className="category-delete">
      <p className="category-delete-question">{question}</p>
      {used && (
        <fieldset className="chips">
          <legend className="sr-only">옮길 분류</legend>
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
            remove.mutate({ id: category.id, moveTo }, { onError: (err) => onError(err.message) })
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
 * 분류 관리: 추가, 이름 바꾸기, 숨기기, 지출 합계에서 빼기, 삭제.
 * 삭제할 때 그 분류를 쓰는 내역·반복 항목은 같은 유형의 다른 분류로 옮긴다.
 */
export function CategoryManager({ categories, onClose }: Props) {
  const dialogRef = useRef<HTMLDialogElement>(null)
  const editRef = useRef<HTMLInputElement>(null)
  const addRef = useRef<HTMLInputElement>(null)
  const ids = useId()

  const [type, setType] = useState<TransactionType>('expense')
  const [editingId, setEditingId] = useState<string | null>(null)
  const [draftName, setDraftName] = useState('')
  const [adding, setAdding] = useState(false)
  const [newName, setNewName] = useState('')
  // 삭제 확인 패널을 연 분류. 한 번에 한 행만
  const [deletingId, setDeletingId] = useState<string | null>(null)
  // 오류는 누른 자리 바로 아래에 보여 준다. where는 분류 id, 'add'(추가 줄), 'list'(그 밖)
  const [error, setError] = useState<{ where: string; message: string } | null>(null)
  const errorAt = (where: string) => (error?.where === where ? error.message : null)

  const create = useCreateCategory()
  const update = useUpdateCategory()

  useEffect(() => {
    const dialog = dialogRef.current
    if (dialog && !dialog.open) dialog.showModal()
  }, [])

  useEffect(() => {
    if (editingId) editRef.current?.focus()
  }, [editingId])

  useEffect(() => {
    if (adding) addRef.current?.focus()
  }, [adding])

  // 숨긴 분류도 목록에 남겨 다시 보이게 할 수 있게 한다
  const list = categories.filter((c) => c.type === type).sort((a, b) => a.sortOrder - b.sortOrder)

  const close = () => dialogRef.current?.close()

  function changeType(next: TransactionType) {
    setType(next)
    setEditingId(null)
    setDeletingId(null)
    setAdding(false)
    setError(null)
  }

  /** 한 번에 한 행만 펼친다. 다른 행을 펼치면 앞 행에서 고치던 이름은 버린다 */
  function startEdit(category: Category) {
    setEditingId(category.id)
    setDeletingId(null)
    setDraftName(category.name)
    setAdding(false)
    setError(null)
  }

  function apply(id: string, patch: CategoryPatch, where: string, onDone?: () => void) {
    update.mutate(
      { id, patch },
      {
        onSuccess: () => {
          setError(null)
          onDone?.()
        },
        onError: (err) => setError({ where, message: err.message }),
      },
    )
  }

  function closeEdit() {
    setEditingId(null)
    setDeletingId(null)
    setError(null)
  }

  function openDelete(id: string) {
    setDeletingId(id)
    setError(null)
  }

  const deletePanel = (category: Category) =>
    deletingId === category.id && (
      <CategoryDeletePanel
        category={category}
        categories={categories}
        onCancel={() => setDeletingId(null)}
        onError={(message) => setError({ where: category.id, message })}
      />
    )

  function closeAdd() {
    setAdding(false)
    setError(null)
  }

  function rename(event: FormEvent, id: string) {
    event.preventDefault()
    apply(id, { name: draftName }, id, () => setEditingId(null))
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
          <h2 id={`${ids}-title`}>분류 관리</h2>
          <button type="button" className="text-button" onClick={close}>
            닫기
          </button>
        </header>

        <div className="type-toggle" role="radiogroup" aria-label="구분">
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
          {list.map((category) =>
            category.id === editingId ? (
              <li key={category.id} className="category-item category-item-editing">
                <form className="category-add-row" onSubmit={(e) => rename(e, category.id)}>
                  <input
                    ref={editRef}
                    aria-label={`${category.name} 새 이름`}
                    maxLength={CATEGORY_NAME_MAX}
                    enterKeyHint="done"
                    autoComplete="off"
                    value={draftName}
                    onChange={(e) => setDraftName(e.target.value)}
                    onKeyDown={onEscape(closeEdit)}
                  />
                  <button type="submit" disabled={update.isPending}>
                    저장
                  </button>
                </form>
                <div className="category-edit-options">
                  {category.type === 'expense' && (
                    <div>
                      <button
                        type="button"
                        role="switch"
                        className="switch"
                        aria-checked={category.excludeFromTotal}
                        disabled={update.isPending}
                        onClick={() =>
                          apply(
                            category.id,
                            { excludeFromTotal: !category.excludeFromTotal },
                            category.id,
                          )
                        }
                      >
                        <span className="switch-track" aria-hidden="true" />
                        지출 합계에서 빼기
                      </button>
                      <p className="category-hint">지난 달 합계에도 바로 반영돼요.</p>
                    </div>
                  )}
                  <button
                    type="button"
                    className="category-action"
                    disabled={update.isPending}
                    onClick={() =>
                      apply(category.id, { hidden: true }, category.id, () => setEditingId(null))
                    }
                  >
                    숨기기
                  </button>
                  <button
                    type="button"
                    className="category-action category-action-danger"
                    onClick={() => openDelete(category.id)}
                  >
                    삭제
                  </button>
                </div>
                {deletePanel(category)}
                <p className="inline-error" role="alert">
                  {errorAt(category.id)}
                </p>
              </li>
            ) : (
              <li key={category.id} className="category-item" data-hidden={category.hidden}>
                <span className="category-name">{category.name}</span>
                {category.excludeFromTotal && <span className="tag">합계 제외</span>}
                {category.hidden ? (
                  <>
                    <button
                      type="button"
                      className="category-action category-action-accent"
                      disabled={update.isPending}
                      onClick={() => apply(category.id, { hidden: false }, 'list')}
                    >
                      다시 보이기
                    </button>
                    <button
                      type="button"
                      className="category-action category-action-danger"
                      aria-label={`${category.name} 삭제`}
                      onClick={() => openDelete(category.id)}
                    >
                      삭제
                    </button>
                    {deletePanel(category)}
                    {errorAt(category.id) && (
                      <p className="inline-error category-row-error" role="alert">
                        {errorAt(category.id)}
                      </p>
                    )}
                  </>
                ) : (
                  <button
                    type="button"
                    className="category-action"
                    aria-label={`${category.name} 고치기`}
                    onClick={() => startEdit(category)}
                  >
                    고치기
                  </button>
                )}
              </li>
            ),
          )}
        </ul>

        {adding ? (
          <form className="category-add" onSubmit={add}>
            <div className="category-add-row">
              <input
                ref={addRef}
                aria-label="새 분류 이름"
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
              {type === 'expense' ? '지출' : '수입'} 분류로 추가돼요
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
              setError(null)
            }}
          >
            + 분류 추가
          </button>
        )}

        <p className="form-error" role="alert">
          {errorAt('list')}
        </p>
      </div>
    </dialog>
  )
}
