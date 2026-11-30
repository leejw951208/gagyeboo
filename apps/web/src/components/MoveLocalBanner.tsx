import { useEffect, useState } from 'react'
import {
  browserStorage,
  declineMove,
  movedMessage,
  recordsToMove,
  type LocalRecords,
  type MoveStorage,
} from '../data/moveLocal'
import { useMoveLocalRecords } from '../data/queries'

/** 옮긴 뒤 안내가 저절로 닫히기까지(ms) */
const MOVED_NOTICE_MS = 8000

type View =
  | { kind: 'offer' }
  | { kind: 'moved'; message: string }
  | { kind: 'conflict' }
  | { kind: 'rejected'; message: string }
  | { kind: 'closed' }

/** 앱을 열 때 한 번 본다. 저장소가 막혀 있거나 읽지 못하면 묻지 않는다 */
function findRecords(): { storage: MoveStorage; records: LocalRecords } | null {
  const storage = browserStorage()
  if (!storage) return null
  try {
    const records = recordsToMove(storage)
    return records && { storage, records }
  } catch {
    return null
  }
}

/**
 * 옛 기록 옮기기: 서버에 붙기 전 이 기기 브라우저에 적어 둔 기록이 있으면 서버로 옮길지 묻는다.
 * 나중에는 이번에만 닫고(다시 열면 또 묻는다), 서버에 이미 기록이 있어 옮기지 못하면 다시 묻지 않는다.
 * 서버가 옮길 수 없는 기록이라고 하면(400) 그 문구와 닫기를 보이고, 닫으면 다시 묻지 않는다(기록은 그대로).
 * 옮기면 같은 자리에 옮긴 내역 수(물어본 수와 같음)를 알리고, 닫기를 누르거나 8초가 지나면 닫는다.
 */
export function MoveLocalBanner() {
  const [found] = useState(findRecords)
  if (!found) return null
  return <Banner storage={found.storage} records={found.records} />
}

function Banner({ storage, records }: { storage: MoveStorage; records: LocalRecords }) {
  const move = useMoveLocalRecords(storage)
  const [view, setView] = useState<View>({ kind: 'offer' })
  const close = () => setView({ kind: 'closed' })

  useEffect(() => {
    if (view.kind !== 'moved') return
    const timer = window.setTimeout(() => setView({ kind: 'closed' }), MOVED_NOTICE_MS)
    return () => window.clearTimeout(timer)
  }, [view.kind])

  if (view.kind === 'closed') return null

  if (view.kind === 'rejected') {
    return (
      <div className="move-banner" role="alert">
        <p>{view.message}</p>
        <div className="move-banner-actions">
          <button
            type="button"
            className="secondary-button"
            onClick={() => {
              declineMove(storage)
              close()
            }}
          >
            닫기
          </button>
        </div>
      </div>
    )
  }

  if (view.kind === 'moved' || view.kind === 'conflict') {
    return (
      <div className="move-banner" role="status">
        <p>
          {view.kind === 'moved'
            ? view.message
            : '서버에 이미 기록이 있어 이 기기의 기록은 옮기지 않았어요.'}
        </p>
        <div className="move-banner-actions">
          <button type="button" className="secondary-button" onClick={close}>
            닫기
          </button>
        </div>
      </div>
    )
  }

  return (
    <section className="move-banner" aria-label="옛 기록 옮기기">
      <p>
        {records.count > 0
          ? `이 기기에 있던 기록 ${records.count}건을 서버로 옮길까요?`
          : '이 기기에 있던 기록을 서버로 옮길까요?'}
      </p>
      <div className="move-banner-actions">
        <button
          type="button"
          className="primary-button"
          disabled={move.isPending}
          onClick={() =>
            move.mutate(records, {
              onSuccess: (result) =>
                setView(
                  result.kind === 'moved'
                    ? { kind: 'moved', message: movedMessage(records) }
                    : result,
                ),
            })
          }
        >
          {move.isPending ? '옮기는 중…' : '옮기기'}
        </button>
        <button
          type="button"
          className="secondary-button"
          disabled={move.isPending}
          onClick={close}
        >
          나중에
        </button>
      </div>
      {move.error && (
        <p className="inline-error" role="alert">
          {move.error.message}
        </p>
      )}
    </section>
  )
}
