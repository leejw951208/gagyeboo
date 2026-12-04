import { useEffect, useState } from 'react'
import { useRestoreTransactions } from '../data/queries'

/** 안내가 떠 있는 시간(ms) */
const NOTICE_MS = 6000

interface Props {
  /** 방금 휴지통으로 보낸 내역 id */
  ids: readonly string[]
  /** 안내 문구. 예: 'N건을 휴지통으로 옮겼어요', '이 회차를 건너뛰었어요' */
  message: string
  /** 시간이 다 됐거나 되돌렸을 때. 부모가 같은 함수를 계속 넘겨야 시간이 처음부터 다시 가지 않는다 */
  onDone: () => void
}

/**
 * 휴지통으로 보낸 뒤 6초 동안 뜨는 '{message} · 되돌리기' 안내(여러 건 지우기, 반복 회차 건너뛰기).
 * 되돌리기는 방금 보낸 것을 되살린다. 되살리는 동안은 닫지 않고, 실패하면 문구를 보여 주고 다시 6초를 센다
 */
export function TrashNotice({ ids, message, onDone }: Props) {
  const restore = useRestoreTransactions()
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    if (restore.isPending) return
    const timer = window.setTimeout(onDone, NOTICE_MS)
    return () => window.clearTimeout(timer)
  }, [restore.isPending, error, onDone])

  return (
    <div className="toast" role="status">
      <p className="toast-text">{error ?? message}</p>
      <button
        type="button"
        className="toast-action"
        disabled={restore.isPending}
        onClick={() =>
          restore.mutate([...ids], {
            onSuccess: onDone,
            onError: (err) => setError(err.message),
          })
        }
      >
        되돌리기
      </button>
    </div>
  )
}
