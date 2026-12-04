import type { CategoryMap, IsoDate, MonthAlert } from '@gagyeboo/shared/ledger'
import { useEffect, useId, useRef } from 'react'
import { alertTimeLabel, isNewAlert } from '../lib/alerts'
import { CategoryBadge } from './CategoryBadge'

interface Props {
  /** 이번 달 알림(시각이 늦은 순서) */
  alerts: readonly MonthAlert[]
  categories: CategoryMap
  /** 이번에 열기 전 마지막으로 연 시각. 이보다 늦은 알림을 새 알림으로 굵게 보인다 */
  seenBefore: number | null
  today: IsoDate
  onClose: () => void
}

/**
 * 앱 안 알림: 이번 달 반복 자동 기록과 분류 한도·분배 계획 80%·100% 도달.
 * 줄마다 아이콘(자동 기록은 그 분류 뱃지, 80%는 주황 점, 100%는 빨간 점)·문구·시각
 */
export function AlertsSheet({ alerts, categories, seenBefore, today, onClose }: Props) {
  const dialogRef = useRef<HTMLDialogElement>(null)
  const ids = useId()

  useEffect(() => {
    const dialog = dialogRef.current
    if (dialog && !dialog.open) dialog.showModal()
  }, [])

  const close = () => dialogRef.current?.close()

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
          <h2 id={`${ids}-title`}>알림</h2>
          <button type="button" className="text-button" onClick={close}>
            닫기
          </button>
        </header>

        {alerts.length === 0 ? (
          <p className="alert-empty">이번 달 알림이 없어요.</p>
        ) : (
          <ul className="alert-list">
            {alerts.map((alert) => {
              const fresh = isNewAlert(alert, seenBefore)
              return (
                <li key={alert.key} className="alert-item" data-new={fresh}>
                  {alert.kind === 'recorded' ? (
                    <CategoryBadge category={categories.get(alert.categoryId ?? '')} />
                  ) : (
                    <span className="alert-dot" data-kind={alert.kind} aria-hidden="true" />
                  )}
                  <p className="alert-message">
                    {fresh && <span className="sr-only">새 알림 </span>}
                    {alert.message}
                  </p>
                  <time className="alert-time" dateTime={alert.at}>
                    {alertTimeLabel(alert.at, today)}
                  </time>
                </li>
              )
            })}
          </ul>
        )}
      </div>
    </dialog>
  )
}
