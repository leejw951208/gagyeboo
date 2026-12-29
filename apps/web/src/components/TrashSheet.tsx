import { formatWon, type CategoryMap, type IsoDate } from '@gagyeboo/shared/ledger'
import { useEffect, useId, useRef, useState } from 'react'
import { useEmptyTrash, useRestoreTransactions, useTrash } from '../data/queries'
import { amountKind } from '../lib/amountKind'
import { fromLiveRule } from '../lib/occurrence'
import { CategoryBadge } from './CategoryBadge'
import { OwnerTag } from './OwnerTag'

interface Props {
  categories: CategoryMap
  /** 지금 있는 반복 항목 id. 반복 항목이 지워져 연결만 남은 내역에는 '자동' 표시를 하지 않는다 */
  ruleIds: ReadonlySet<string>
  today: IsoDate
  onClose: () => void
}

/** 거래일. '11월 28일', 올해가 아니면 '2025년 11월 28일' */
function dateLabel(date: IsoDate, today: IsoDate): string {
  const [y, m, d] = date.split('-').map(Number)
  return date.slice(0, 4) === today.slice(0, 4) ? `${m}월 ${d}일` : `${y}년 ${m}월 ${d}일`
}

/**
 * 휴지통: 지운 내역을 지운 시각이 늦은 순서로 보여 주고, 줄마다 되살리거나 한 번에 비운다(실제 삭제).
 * 비워도 자동 기록이 그 회차를 다시 만들지는 않는다(장부 코어의 emptyTrash)
 */
export function TrashSheet({ categories, ruleIds, today, onClose }: Props) {
  const dialogRef = useRef<HTMLDialogElement>(null)
  const ids = useId()
  const trash = useTrash()
  const restore = useRestoreTransactions()
  const empty = useEmptyTrash()
  const [confirming, setConfirming] = useState(false)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    const dialog = dialogRef.current
    if (dialog && !dialog.open) dialog.showModal()
  }, [])

  const close = () => dialogRef.current?.close()
  const items = trash.data ?? []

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
          <h2 id={`${ids}-title`}>휴지통</h2>
          <button type="button" className="text-button" onClick={close}>
            닫기
          </button>
        </header>

        {trash.data &&
          (items.length === 0 ? (
            <p className="trash-empty">휴지통이 비어 있어요.</p>
          ) : (
            <>
            {confirming ? (
              <div className="category-delete trash-confirm">
                <p className="category-delete-question">휴지통의 내역 {items.length}건을 완전히 삭제할까요?</p>
                <p className="category-delete-warning">삭제하면 되돌릴 수 없어요.</p>
                <div className="category-delete-actions">
                  <button
                    type="button"
                    className="category-delete-confirm"
                    disabled={empty.isPending}
                    onClick={() =>
                      empty.mutate(undefined, {
                        onSuccess: () => {
                          setError(null)
                          setConfirming(false)
                        },
                        onError: (err) => setError(err.message),
                      })
                    }
                  >
                    모두 삭제
                  </button>
                  <button type="button" className="category-action" onClick={() => setConfirming(false)}>
                    취소
                  </button>
                </div>
              </div>
            ) : (
              <button type="button" className="category-action category-action-danger trash-empty-open" onClick={() => setConfirming(true)}>
                휴지통 비우기
              </button>
            )}
            <ul className="trash-list">
              {items.map((tx) => {
                const kind = amountKind(tx, categories)
                const isIncome = kind === 'income'
                const category = categories.get(tx.categoryId)
                return (
                  <li key={tx.id} className="trash-item">
                    <CategoryBadge category={category} />
                    <span className="row-main">
                      <span className="row-category">{category?.name ?? '카테고리 없음'}</span>
                      <OwnerTag owner={tx.owner} />
                      {fromLiveRule(tx, ruleIds) && <span className="tag">자동</span>}
                    </span>
                    <span className="row-sub">
                      <span>{dateLabel(tx.date, today)}</span>
                      {tx.merchant && <span className="trash-memo">{tx.merchant}</span>}
                      {tx.memo && <span className="trash-memo">{tx.memo}</span>}
                    </span>
                    <span className="trash-amount amount" data-kind={kind}>
                      <span className="sr-only">{isIncome ? '수입' : '지출'} </span>
                      {isIncome ? '+' : ''}
                      {formatWon(tx.amount)}
                    </span>
                    <button
                      type="button"
                      className="trash-restore"
                      disabled={restore.isPending}
                      onClick={() =>
                        restore.mutate([tx.id], {
                          onSuccess: () => setError(null),
                          onError: (err) => setError(err.message),
                        })
                      }
                    >
                      되살리기
                    </button>
                  </li>
                )
              })}
            </ul>
            </>
          ))}

        <p className="form-error" role="alert">
          {error ?? trash.error?.message}
        </p>
      </div>
    </dialog>
  )
}
