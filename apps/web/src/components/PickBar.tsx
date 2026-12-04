interface Props {
  /** 지울 수 있는 고른 내역 수 */
  count: number
  pending: boolean
  error: string | null
  onDelete: () => void
  onCancel: () => void
}

/**
 * 내역을 고르는 동안 아래에 뜨는 막대: 'N건 선택 · 지우기 · 취소'.
 * 지우기는 확인 창 없이 휴지통으로 보낸다(되살릴 수 있고, 지운 뒤 되돌리기 안내가 뜬다)
 */
export function PickBar({ count, pending, error, onDelete, onCancel }: Props) {
  return (
    <div className="pick-bar" role="group" aria-label="고른 내역">
      <p className="pick-count" aria-live="polite">
        {count}건 선택
      </p>
      <button
        type="button"
        className="pick-delete"
        disabled={count === 0 || pending}
        onClick={onDelete}
      >
        지우기
      </button>
      <button type="button" className="pick-cancel" onClick={onCancel}>
        취소
      </button>
      {error && (
        <p className="pick-error" role="alert">
          {error}
        </p>
      )}
    </div>
  )
}
