import { useState } from 'react'
import {
  browserStorage,
  recordsToMove,
  type LocalRecords,
  type MoveStorage,
} from '../data/moveLocal'
import { useMoveLocalRecords } from '../data/queries'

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
 */
export function MoveLocalBanner() {
  const [found] = useState(findRecords)
  if (!found) return null
  return <Banner storage={found.storage} records={found.records} />
}

function Banner({ storage, records }: { storage: MoveStorage; records: LocalRecords }) {
  const move = useMoveLocalRecords(storage)
  const [view, setView] = useState<'offer' | 'conflict' | 'closed'>('offer')

  if (view === 'closed') return null

  if (view === 'conflict') {
    return (
      <div className="move-banner" role="status">
        <p>서버에 이미 기록이 있어 이 기기의 기록은 옮기지 않았어요.</p>
        <div className="move-banner-actions">
          <button type="button" className="secondary-button" onClick={() => setView('closed')}>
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
              onSuccess: (result) => setView(result === 'moved' ? 'closed' : 'conflict'),
            })
          }
        >
          {move.isPending ? '옮기는 중…' : '옮기기'}
        </button>
        <button
          type="button"
          className="secondary-button"
          disabled={move.isPending}
          onClick={() => setView('closed')}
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
