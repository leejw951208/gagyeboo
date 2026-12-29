import { dayLabel, formatWon, type CategoryMap } from '@gagyeboo/shared/ledger'
import { useEffect, useId, useRef, useState } from 'react'
import type { OutboxItem } from '../data/outbox'
import { amountKind } from '../lib/amountKind'
import { toPendingEntry } from '../lib/pending'
import { CategoryBadge } from './CategoryBadge'

interface Props {
  /** 누른 보내기 전 내역(보낼 줄) */
  item: OutboxItem
  categories: CategoryMap
  /** 줄에서 뺀다(서버에 보내지 않는다) */
  onDelete: () => void
  /** 기록 시트로 열어 고친다. 고치면 같은 id로 다시 줄에 넣는다 */
  onEdit: () => void
  onClose: () => void
}

/**
 * 보내기 전 내역을 누르면 뜨는 작은 시트: 내용과 (서버가 거절했으면) 그 문구, '지우기'·'고쳐서 다시 보내기'.
 * 지우면 되살릴 수 없으므로(서버 휴지통에 가지 않는다) 다른 삭제처럼 한 번 더 누르게 한다
 */
export function PendingSheet({ item, categories, onDelete, onEdit, onClose }: Props) {
  const dialogRef = useRef<HTMLDialogElement>(null)
  const ids = useId()
  const [confirming, setConfirming] = useState(false)

  useEffect(() => {
    const dialog = dialogRef.current
    if (dialog && !dialog.open) dialog.showModal()
  }, [])

  const close = () => dialogRef.current?.close()
  const entry = toPendingEntry(item)
  const category = categories.get(entry.categoryId)
  const kind = amountKind(entry, categories)
  const details = [entry.merchant, entry.memo, entry.paymentMethod].filter((v) => v !== null)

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
          <h2 id={`${ids}-title`}>보내기 전 내역</h2>
          <button type="button" className="text-button" onClick={close}>
            닫기
          </button>
        </header>

        <div className="pending-summary">
          <CategoryBadge category={category} />
          <p className="pending-main">
            <span className="row-category">{category?.name ?? '카테고리 없음'}</span>
            <span className="pending-sub">
              <span>{dayLabel(entry.date)}</span>
              {details.map((text, i) => (
                <span key={i} className="row-pay">
                  {text}
                </span>
              ))}
            </span>
          </p>
          <p className="pending-amount amount" data-kind={kind}>
            <span className="sr-only">{entry.type === 'income' ? '수입 ' : '지출 '}</span>
            {entry.type === 'income' ? '+' : ''}
            {formatWon(entry.amount)}
          </p>
        </div>

        {item.error !== null && (
          <p className="delete-warning pending-error" role="alert">
            {item.error}
          </p>
        )}

        <footer className="sheet-actions">
          <button
            type="button"
            className="danger-button"
            onClick={() => {
              if (!confirming) {
                setConfirming(true)
                return
              }
              onDelete()
              close()
            }}
          >
            {confirming ? '한 번 더 누르면 지우기' : '지우기'}
          </button>
          <button
            type="button"
            className="primary-button"
            onClick={() => {
              onEdit()
              close()
            }}
          >
            고쳐서 다시 보내기
          </button>
        </footer>
      </div>
    </dialog>
  )
}
