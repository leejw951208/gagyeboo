import { useEffect, useId, useMemo, useRef, useState, type FormEvent } from 'react'
import { CATEGORY_NAME_MAX } from '../data/localLedger'
import { useCreateCategory, useDeleteTransaction, useSaveTransaction } from '../data/queries'
import type { Category, Transaction, TransactionType } from '../data/types'
import { todayKST } from '../lib/date'
import { addAmount, formatNumber, parseAmountInput } from '../lib/money'

interface Props {
  /** null이면 새 내역 */
  tx: Transaction | null
  categories: readonly Category[]
  usage: Record<string, number>
  paymentMethods: readonly string[]
  onClose: () => void
  onSaved: (tx: Transaction) => void
}

const QUICK_AMOUNTS = [
  { label: '+1천', value: 1_000 },
  { label: '+5천', value: 5_000 },
  { label: '+1만', value: 10_000 },
]

const SUGGESTED_PAYMENTS = ['현금', '체크카드', '신용카드', '계좌이체']

/** 기록 화면: 금액 → 분류 → 저장 순서로 적는다 */
export function EntrySheet({ tx, categories, usage, paymentMethods, onClose, onSaved }: Props) {
  const dialogRef = useRef<HTMLDialogElement>(null)
  const amountRef = useRef<HTMLInputElement>(null)
  const newNameRef = useRef<HTMLInputElement>(null)
  const ids = useId()
  const newCategoryFormId = `${ids}-new-category`

  const [type, setType] = useState<TransactionType>(tx?.type ?? 'expense')
  const [amount, setAmount] = useState<number | null>(tx?.amount ?? null)
  const [categoryId, setCategoryId] = useState<string | null>(tx?.categoryId ?? null)
  const [date, setDate] = useState(tx?.date ?? todayKST())
  const [paymentMethod, setPaymentMethod] = useState(tx?.paymentMethod ?? '')
  const [memo, setMemo] = useState(tx?.memo ?? '')
  const [error, setError] = useState<string | null>(null)
  const [confirmingDelete, setConfirmingDelete] = useState(false)
  // 기록하다가 맞는 분류가 없으면 그 자리에서 만든다
  const [adding, setAdding] = useState(false)
  const [newName, setNewName] = useState('')
  const [addError, setAddError] = useState<string | null>(null)
  // isPending은 다음 렌더까지 갱신되지 않아, 연달아 제출하면 두 번 만들 수 있다
  const addInFlight = useRef(false)

  const save = useSaveTransaction()
  const remove = useDeleteTransaction()
  const createCategory = useCreateCategory()

  useEffect(() => {
    if (adding) newNameRef.current?.focus()
  }, [adding])

  useEffect(() => {
    const dialog = dialogRef.current
    if (dialog && !dialog.open) dialog.showModal()
    if (!tx) amountRef.current?.focus()
  }, [tx])

  // 자주 쓴 분류가 앞에 온다. 숨긴 분류는 고쳐 쓰는 내역의 원래 분류일 때만 보인다
  const originalCategoryId = tx?.categoryId
  const choices = useMemo(
    () =>
      categories
        .filter((c) => c.type === type && (!c.hidden || c.id === originalCategoryId))
        .sort((a, b) => (usage[b.id] ?? 0) - (usage[a.id] ?? 0) || a.sortOrder - b.sortOrder),
    [categories, type, usage, originalCategoryId],
  )

  const payments = useMemo(
    () => [...new Set([...paymentMethods, ...SUGGESTED_PAYMENTS])],
    [paymentMethods],
  )

  const close = () => dialogRef.current?.close()

  function changeType(next: TransactionType) {
    setType(next)
    if (categories.find((c) => c.id === categoryId)?.type !== next) setCategoryId(null)
  }

  function toggleAdding(open: boolean) {
    setAdding(open)
    setAddError(null)
  }

  /**
   * 새 분류 입력칸은 바깥 기록 폼이 아니라 따로 둔 폼(newCategoryFormId)에 묶여 있다.
   * 그래서 Enter를 누르면 브라우저가 이 폼만 제출하고, 한글 조합 중 Enter도 알아서 처리한다.
   */
  function addCategory(event: FormEvent) {
    event.preventDefault()
    if (addInFlight.current) return
    addInFlight.current = true
    createCategory.mutate(
      { type, name: newName },
      {
        onSuccess: (created) => {
          setCategoryId(created.id)
          setNewName('')
          toggleAdding(false)
        },
        onError: (err) => {
          // 입력 줄 바로 아래에 보여 준다. 시트 맨 아래 오류는 화면 밖이라 안 보일 수 있다
          setAddError(err.message)
          newNameRef.current?.focus()
        },
        onSettled: () => {
          addInFlight.current = false
        },
      },
    )
  }

  function submit(event: FormEvent) {
    event.preventDefault()
    if (amount === null || amount <= 0) {
      setError('금액을 입력하세요.')
      amountRef.current?.focus()
      return
    }
    if (categoryId === null) {
      setError('분류를 고르세요.')
      return
    }
    setError(null)
    save.mutate(
      {
        id: tx?.id ?? null,
        input: { type, amount, date, categoryId, paymentMethod, memo },
      },
      {
        onSuccess: (saved) => {
          onSaved(saved)
          close()
        },
        onError: (err) => setError(err.message),
      },
    )
  }

  function deleteTx() {
    if (!tx) return
    if (!confirmingDelete) {
      setConfirmingDelete(true)
      return
    }
    remove.mutate(tx.id, { onSuccess: close, onError: (err) => setError(err.message) })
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
      <form className="sheet-body" onSubmit={submit} noValidate>
        <header className="sheet-head">
          <h2 id={`${ids}-title`}>{tx ? '내역 고치기' : '새 내역'}</h2>
          <button type="button" className="text-button" onClick={close}>
            닫기
          </button>
        </header>

        <div className="type-toggle" role="radiogroup" aria-label="구분">
          {(['expense', 'income'] as const).map((value) => (
            <label key={value} className="type-option">
              <input
                type="radio"
                name="type"
                value={value}
                checked={type === value}
                onChange={() => changeType(value)}
              />
              <span>{value === 'expense' ? '지출' : '수입'}</span>
            </label>
          ))}
        </div>

        <label className="amount-field" htmlFor={`${ids}-amount`}>
          <span className="field-label">금액</span>
          <span className="amount-input">
            <span className="won-sign" aria-hidden="true">
              ₩
            </span>
            <input
              ref={amountRef}
              id={`${ids}-amount`}
              inputMode="numeric"
              autoComplete="off"
              enterKeyHint="next"
              placeholder="0"
              value={amount === null ? '' : formatNumber(amount)}
              onChange={(event) => {
                const next = parseAmountInput(event.target.value)
                if (next !== undefined) setAmount(next)
              }}
            />
          </span>
        </label>
        <div className="quick-amounts">
          {QUICK_AMOUNTS.map((quick) => (
            <button
              key={quick.value}
              type="button"
              className="quick"
              onClick={() => setAmount(addAmount(amount, quick.value))}
            >
              {quick.label}
            </button>
          ))}
          <button type="button" className="quick quick-clear" onClick={() => setAmount(null)}>
            지우기
          </button>
        </div>

        <fieldset className="chips">
          <legend className="field-label">분류</legend>
          {choices.map((category) => (
            <label key={category.id} className="chip">
              <input
                type="radio"
                name="category"
                value={category.id}
                checked={categoryId === category.id}
                onChange={() => setCategoryId(category.id)}
              />
              <span>{category.name}</span>
            </label>
          ))}
          <button
            type="button"
            className="chip-add"
            aria-expanded={adding}
            onClick={() => toggleAdding(!adding)}
          >
            + 새 분류
          </button>
        </fieldset>
        {adding && (
          <div className="category-add">
            <div className="category-add-row">
              <input
                ref={newNameRef}
                form={newCategoryFormId}
                aria-label="새 분류 이름"
                maxLength={CATEGORY_NAME_MAX}
                placeholder="예: 커피"
                enterKeyHint="done"
                autoComplete="off"
                value={newName}
                onChange={(e) => setNewName(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key !== 'Escape') return
                  // 시트는 그대로 두고 입력 줄만 닫는다
                  e.preventDefault()
                  e.stopPropagation()
                  toggleAdding(false)
                }}
              />
              <button type="submit" form={newCategoryFormId} disabled={createCategory.isPending}>
                추가
              </button>
            </div>
            <p className="category-add-hint">
              {type === 'expense' ? '지출' : '수입'} 분류로 추가돼요
            </p>
            <p className="inline-error" role="alert">
              {addError}
            </p>
          </div>
        )}

        <div className="fields">
          <label className="field">
            <span className="field-label">날짜</span>
            <input type="date" value={date} required onChange={(e) => setDate(e.target.value)} />
          </label>
          <label className="field">
            <span className="field-label">결제수단 (선택)</span>
            <input
              list={`${ids}-payments`}
              maxLength={30}
              placeholder="현금, 신한카드 등"
              value={paymentMethod}
              onChange={(e) => setPaymentMethod(e.target.value)}
            />
            <datalist id={`${ids}-payments`}>
              {payments.map((p) => (
                <option key={p} value={p} />
              ))}
            </datalist>
          </label>
          <label className="field field-wide">
            <span className="field-label">메모 (선택)</span>
            <input
              maxLength={200}
              placeholder="어디에 썼는지 적어 두세요"
              value={memo}
              onChange={(e) => setMemo(e.target.value)}
            />
          </label>
        </div>

        <p className="form-error" role="alert">
          {error}
        </p>

        <footer className="sheet-actions">
          {tx && (
            <button
              type="button"
              className="danger-button"
              onClick={deleteTx}
              disabled={remove.isPending}
            >
              {confirmingDelete ? '한 번 더 누르면 삭제' : '삭제'}
            </button>
          )}
          <button type="submit" className="primary-button" disabled={save.isPending}>
            {tx ? '고친 내용 저장' : '저장'}
          </button>
        </footer>
      </form>
      {/* 새 분류 입력칸 전용 폼. 폼 안에 폼을 둘 수 없어서 바깥에 두고 form 속성으로 묶는다 */}
      <form id={newCategoryFormId} onSubmit={addCategory} />
    </dialog>
  )
}
