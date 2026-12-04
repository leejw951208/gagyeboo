import { useEffect } from 'react'
import type { OutboxItem } from '../data/outbox'
import { QUEUED_NOTICE } from './EntrySheet'

interface Props {
  /** 보낼 줄(모든 달) */
  items: readonly OutboxItem[]
  /** 보내는 중이면 '지금 보내기'를 누를 수 없다 */
  flushing: boolean
  onFlush: () => void
}

/**
 * 내역 칸 위 안내: '아직 보내지 않은 내역 N건 · 지금 보내기'.
 * 서버가 거절한 것이 있으면 '보내지 못한 내역이 있어요'와 그 문구(같은 문구는 한 번). 줄이 비면 보이지 않는다
 */
export function OutboxBanner({ items, flushing, onFlush }: Props) {
  if (items.length === 0) return null
  const errors = [...new Set(items.flatMap((item) => (item.error === null ? [] : [item.error])))]
  return (
    <section className="outbox-banner" aria-label="보내기 전 내역">
      <p>
        <span role="status">아직 보내지 않은 내역 {items.length}건</span> ·{' '}
        <button type="button" className="text-button" disabled={flushing} onClick={onFlush}>
          {flushing ? '보내는 중…' : '지금 보내기'}
        </button>
      </p>
      {errors.length > 0 && (
        <p className="outbox-failed" role="alert">
          <strong>보내지 못한 내역이 있어요</strong>
          {errors.map((message) => (
            <span key={message}>{message}</span>
          ))}
        </p>
      )}
    </section>
  )
}

/** 안내가 떠 있는 시간(ms) */
const NOTICE_MS = 4000

/** 새 내역을 보낼 줄에 넣고 기록 시트를 닫은 뒤 잠깐 뜨는 '연결되면 보낼게요.' */
export function QueuedNotice({ onDone }: { onDone: () => void }) {
  useEffect(() => {
    const timer = window.setTimeout(onDone, NOTICE_MS)
    return () => window.clearTimeout(timer)
  }, [onDone])
  return (
    <div className="toast" role="status">
      <p className="toast-text toast-text-only">{QUEUED_NOTICE}</p>
    </div>
  )
}
