import {
  DRAFTS_MAX,
  MERCHANT_MAX,
  categoryStyle,
  formatNumber,
  formatWon,
  parseAmountInput,
  type Category,
  type IsoDate,
  type TransactionType,
} from '@gagyeboo/shared/ledger'
import { useEffect, useId, useMemo, useRef, useState } from 'react'
import { readLastOwner, writeLastOwner } from '../data/lastOwner'
import { browserStorage } from '../data/moveLocal'
import { useApplyDrafts, useLookupDrafts } from '../data/queries'
import {
  buildCards,
  cancelQuestion,
  cardErrors,
  draftQueries,
  originalLabel,
  savedCount,
  shortDate,
  toApply,
  type CancelCard,
  type CreateCard,
  type DraftCard,
  type UnrecognizedCard,
} from '../lib/pasteDrafts'
import { parsePaste } from '../lib/smsParse'
import { ExcludeCheck } from './ExcludeCheck'
import { OwnerPicker } from './OwnerPicker'

interface Props {
  categories: readonly Category[]
  usage: Record<string, number>
  paymentMethods: readonly string[]
  today: IsoDate
  onClose: () => void
  /** 저장한 뒤. 만든 내역 중 가장 늦은 거래일(그 달로 옮긴다), 만든 내역이 없으면(취소 처리만) null */
  onSaved: (latestDate: IsoDate | null) => void
  /** 인식하지 못한 문자의 '직접 입력': 찾은 값만 채운 새 기록 시트를 이 시트 위에 연다 */
  onManual: (card: UnrecognizedCard) => void
}

const SUGGESTED_PAYMENTS = ['현금', '체크카드', '신용카드', '계좌이체']

/** 클립보드 읽기가 되는 기기인지. 집 와이파이의 http 주소에서는 대개 없다(https·localhost에서만 열린다) */
const canReadClipboard = () =>
  typeof navigator !== 'undefined' && typeof navigator.clipboard?.readText === 'function'

/**
 * 문자 붙여넣기: 카드·은행 문자를 붙여넣고 '해석하기'를 누르면 문자마다 초안 카드를 만든다.
 * 해석은 이 기기에서만 하고(smsParse), 서버에는 해석 결과만 보내 추천 분류·중복·취소 원래 내역을 맞춰 본 뒤
 * 체크한 카드를 한 번에 저장한다. 문자 원문은 이 시트의 메모리에만 있고 닫으면 버린다(저장소에 두지 않는다)
 */
export function PasteSheet({ categories, usage, paymentMethods, today, onClose, onSaved, onManual }: Props) {
  const dialogRef = useRef<HTMLDialogElement>(null)
  const inputRef = useRef<HTMLTextAreaElement>(null)
  const ids = useId()
  const [text, setText] = useState('')
  const [cards, setCards] = useState<DraftCard[] | null>(null)
  const [errors, setErrors] = useState<ReadonlyMap<string, string>>(new Map())
  const [error, setError] = useState<string | null>(null)
  const lookup = useLookupDrafts()
  const apply = useApplyDrafts()
  const [clipboard] = useState(canReadClipboard)
  // 저장 카드의 몫 처음 값: 이 기기에서 마지막으로 고른 몫(기록 시트와 같다)
  const [initialOwner] = useState(() => readLastOwner(browserStorage()))

  useEffect(() => {
    const dialog = dialogRef.current
    if (dialog && !dialog.open) dialog.showModal()
    // 모달은 첫 버튼(닫기)에 초점을 두므로 입력칸으로 옮긴다
    inputRef.current?.focus()
  }, [])

  // 자주 쓴 분류가 앞에 온다(기록 시트와 같은 순서)
  const choicesOf = useMemo(() => {
    const sorted = (type: TransactionType) =>
      categories
        .filter((c) => c.type === type)
        .sort((a, b) => (usage[b.id] ?? 0) - (usage[a.id] ?? 0) || a.sortOrder - b.sortOrder)
    return { expense: sorted('expense'), income: sorted('income') }
  }, [categories, usage])

  const payments = useMemo(
    () => [...new Set([...paymentMethods, ...SUGGESTED_PAYMENTS])],
    [paymentMethods],
  )

  const close = () => dialogRef.current?.close()
  const count = cards ? savedCount(cards) : 0
  const busy = lookup.isPending || apply.isPending

  async function readClipboard() {
    try {
      const clip = await navigator.clipboard.readText()
      if (clip.trim() === '') return
      // 이미 붙여넣은 글이 있으면 빈 줄을 두고 뒤에 붙인다(여러 건을 차례로 가져올 수 있게)
      setText((current) => (current.trim() === '' ? clip : `${current.trimEnd()}\n\n${clip}`))
      setError(null)
    } catch {
      setError('클립보드를 읽지 못했어요. 입력칸에 직접 붙여넣으세요.')
    }
  }

  function interpret() {
    const messages = parsePaste(text, today)
    setErrors(new Map())
    if (messages.length === 0) {
      setCards(null)
      setError('붙여넣은 문자가 없어요.')
      return
    }
    const queries = draftQueries(messages)
    if (queries.length > DRAFTS_MAX) {
      setError(`한 번에 ${DRAFTS_MAX}건까지 할 수 있어요.`)
      return
    }
    setError(null)
    if (queries.length === 0) {
      setCards(buildCards(messages, [], initialOwner))
      return
    }
    lookup.mutate(queries, {
      onSuccess: (lookups) => setCards(buildCards(messages, lookups, initialOwner)),
      onError: (err) => setError(err.message),
    })
  }

  function update(key: string, patch: Partial<CreateCard> | Partial<CancelCard>) {
    setCards((current) =>
      current && current.map((card) => (card.key === key ? ({ ...card, ...patch } as DraftCard) : card)),
    )
    // 고치면 그 카드의 안내는 지운다
    if (errors.has(key)) {
      const next = new Map(errors)
      next.delete(key)
      setErrors(next)
    }
  }

  function changeType(card: CreateCard, type: TransactionType) {
    const keeps = categories.find((c) => c.id === card.categoryId)?.type === type
    update(card.key, { type, categoryId: keeps ? card.categoryId : null })
  }

  function save() {
    if (!cards) return
    const found = cardErrors(cards)
    setErrors(found)
    if (found.size > 0) {
      const first = [...found.keys()][0]
      document.getElementById(`${ids}-${first}`)?.scrollIntoView({ block: 'center', behavior: 'smooth' })
      return
    }
    setError(null)
    const body = toApply(cards, categories)
    apply.mutate(body, {
      onSuccess: (created) => {
        // 새 내역을 만들었으면 마지막 카드에서 고른 몫을 이 기기의 다음 새 내역 처음 값으로 기억한다
        const lastOwner = body.create.at(-1)?.owner
        if (lastOwner) writeLastOwner(browserStorage(), lastOwner)
        onSaved(created.map((t) => t.date).sort().at(-1) ?? null)
        close()
      },
      onError: (err) => setError(err.message),
    })
  }

  function renderCreate(card: CreateCard) {
    const fieldId = (name: string) => `${ids}-${card.key}-${name}`
    return (
      <li key={card.key} id={`${ids}-${card.key}`} className="draft-card" data-checked={card.checked}>
        <div className="draft-head">
          <label className="draft-check">
            <input
              type="checkbox"
              checked={card.checked}
              onChange={(e) => update(card.key, { checked: e.target.checked })}
            />
            <span>저장</span>
          </label>
          <div className="type-toggle draft-type" role="radiogroup" aria-label="구분">
            {(['expense', 'income'] as const).map((value) => (
              <label key={value} className="type-option">
                <input
                  type="radio"
                  name={fieldId('type')}
                  value={value}
                  checked={card.type === value}
                  onChange={() => changeType(card, value)}
                />
                <span>{value === 'expense' ? '지출' : '수입'}</span>
              </label>
            ))}
          </div>
        </div>
        {card.duplicate && <p className="draft-warning">같은 날 같은 금액·가맹점 내역이 이미 있어요</p>}
        <OwnerPicker name={fieldId('owner')} value={card.owner} onChange={(owner) => update(card.key, { owner })} />
        <div className="draft-fields">
          <label className="field">
            <span className="field-label">금액</span>
            <input
              inputMode="numeric"
              autoComplete="off"
              placeholder="0"
              value={card.amount === null ? '' : formatNumber(card.amount)}
              onChange={(e) => {
                const next = parseAmountInput(e.target.value)
                // 최대 금액을 넘으면(undefined) 받지 않는다(기록 시트와 같다)
                if (next !== undefined) update(card.key, { amount: next })
              }}
            />
          </label>
          <label className="field">
            <span className="field-label">날짜</span>
            <input type="date" value={card.date} onChange={(e) => update(card.key, { date: e.target.value })} />
          </label>
          <label className="field field-wide">
            <span className="field-label">가맹점</span>
            <input
              maxLength={MERCHANT_MAX}
              autoComplete="off"
              value={card.merchant}
              onChange={(e) => update(card.key, { merchant: e.target.value })}
            />
          </label>
          <label className="field field-wide">
            <span className="field-label">카테고리</span>
            <select
              id={fieldId('category')}
              className="draft-select"
              data-empty={card.categoryId === null}
              value={card.categoryId ?? ''}
              onChange={(e) => update(card.key, { categoryId: e.target.value === '' ? null : e.target.value })}
            >
              <option value="">카테고리를 고르세요</option>
              {choicesOf[card.type].map((category) => {
                const icon = categoryStyle(category).icon
                return (
                  <option key={category.id} value={category.id}>
                    {icon ? `${icon} ${category.name}` : category.name}
                  </option>
                )
              })}
            </select>
          </label>
          <label className="field">
            <span className="field-label">결제수단</span>
            <input
              list={`${ids}-payments`}
              maxLength={30}
              autoComplete="off"
              value={card.paymentMethod}
              onChange={(e) => update(card.key, { paymentMethod: e.target.value })}
            />
          </label>
          <label className="field">
            <span className="field-label">메모</span>
            <input
              maxLength={200}
              autoComplete="off"
              value={card.memo}
              onChange={(e) => update(card.key, { memo: e.target.value })}
            />
          </label>
        </div>
        {card.type === 'expense' && (
          <ExcludeCheck
            checked={card.excludeFromTotal}
            category={categories.find((c) => c.id === card.categoryId)}
            onChange={(excludeFromTotal) => update(card.key, { excludeFromTotal })}
          />
        )}
        <p className="inline-error" role="alert">
          {errors.get(card.key) ?? null}
        </p>
      </li>
    )
  }

  function renderCancel(card: CancelCard) {
    const { original } = card
    return (
      <li key={card.key} className="draft-card draft-card-cancel" data-checked={card.checked}>
        <p className="draft-title">
          <span className="tag">취소</span>
          <span>
            {[card.merchant, formatWon(card.amount), shortDate(card.date)].filter(Boolean).join(' · ')}
          </span>
        </p>
        {original ? (
          <>
            <label className="draft-check draft-question">
              <input
                type="checkbox"
                checked={card.checked}
                onChange={(e) => update(card.key, { checked: e.target.checked })}
              />
              <span>{cancelQuestion(original)}</span>
            </label>
            {original.action === 'reduce' && (
              <p className="draft-note">원래 내역: {originalLabel(original.transaction)}</p>
            )}
          </>
        ) : (
          <p className="draft-note">원래 내역을 찾지 못했어요.</p>
        )}
      </li>
    )
  }

  function renderUnrecognized(card: UnrecognizedCard) {
    return (
      <li key={card.key} className="draft-card draft-card-unknown">
        <p className="draft-title">인식하지 못한 문자</p>
        <pre className="draft-raw">{card.raw}</pre>
        <button type="button" className="secondary-button draft-manual" onClick={() => onManual(card)}>
          직접 입력
        </button>
      </li>
    )
  }

  return (
    <dialog
      ref={dialogRef}
      className="sheet paste-sheet"
      aria-labelledby={`${ids}-title`}
      onClose={onClose}
      onClick={(event) => {
        if (event.target === dialogRef.current) close()
      }}
    >
      <div className="sheet-body">
        <header className="sheet-head">
          <h2 id={`${ids}-title`}>문자 붙여넣기</h2>
          <button type="button" className="text-button" onClick={close}>
            닫기
          </button>
        </header>

        <div className="paste-top">
          <label className="field-label" htmlFor={`${ids}-text`}>
            카드·은행 문자 (여러 건도 한 번에)
          </label>
          <textarea
            ref={inputRef}
            id={`${ids}-text`}
            className="paste-input"
            rows={6}
            placeholder="여기에 붙여넣기"
            autoComplete="off"
            autoCorrect="off"
            spellCheck={false}
            value={text}
            onChange={(e) => setText(e.target.value)}
          />
          <p className="paste-hint">문자는 이 기기에서만 읽고, 서버에는 해석한 금액·날짜·가맹점만 보내요.</p>
          <div className="paste-actions">
            {clipboard && (
              <button type="button" className="secondary-button" onClick={readClipboard} disabled={busy}>
                클립보드에서 가져오기
              </button>
            )}
            <button
              type="button"
              className="primary-button"
              onClick={interpret}
              disabled={busy || text.trim() === ''}
            >
              {lookup.isPending ? '해석하는 중…' : '해석하기'}
            </button>
          </div>
        </div>

        {cards && (
          <ul className="draft-cards" aria-label="해석한 문자">
            {cards.map((card) =>
              card.kind === 'create'
                ? renderCreate(card)
                : card.kind === 'cancel'
                  ? renderCancel(card)
                  : renderUnrecognized(card),
            )}
          </ul>
        )}

        <p className="form-error" role="alert">
          {error}
        </p>

        {cards && (
          <footer className="sheet-actions paste-save">
            <button type="button" className="primary-button" onClick={save} disabled={busy || count === 0}>
              {count}건 저장
            </button>
          </footer>
        )}
      </div>
      <datalist id={`${ids}-payments`}>
        {payments.map((p) => (
          <option key={p} value={p} />
        ))}
      </datalist>
    </dialog>
  )
}
