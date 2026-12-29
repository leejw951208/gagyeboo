import { useEffect, useId, useRef, type ReactNode } from 'react'

export interface MenuItem {
  icon: ReactNode
  label: string
  /** 오른쪽에 적는 지금 값(17개, 235만 등). 아직 모르면 빈칸 */
  value: string
  disabled?: boolean
  onSelect: () => void
}

/** 장부 줄 모양의 메뉴. 넓은 화면은 왼쪽 칸에, 좁은 화면은 메뉴 창에 둔다 */
export function MenuList({ items }: { items: readonly MenuItem[] }) {
  return (
    <ul className="menu-list">
      {items.map((item) => (
        <li key={item.label}>
          <button type="button" disabled={item.disabled} onClick={item.onSelect}>
            {item.icon}
            <span className="menu-label">{item.label}</span>
            <span className="menu-value">{item.value}</span>
          </button>
        </li>
      ))}
    </ul>
  )
}

/** 좁은 화면의 메뉴 창. 고르면 이 창을 닫고 그 창을 연다 */
export function MenuSheet({ items, onClose }: { items: readonly MenuItem[]; onClose: () => void }) {
  const dialogRef = useRef<HTMLDialogElement>(null)
  const id = useId()

  useEffect(() => {
    const dialog = dialogRef.current
    if (dialog && !dialog.open) dialog.showModal()
  }, [])

  const close = () => dialogRef.current?.close()
  return (
    <dialog
      ref={dialogRef}
      className="sheet"
      aria-labelledby={id}
      onClose={onClose}
      onClick={(event) => {
        if (event.target === dialogRef.current) close()
      }}
    >
      <div className="sheet-body">
        <header className="sheet-head">
          <h2 id={id}>메뉴</h2>
          <button type="button" className="text-button" onClick={close}>
            닫기
          </button>
        </header>
        <MenuList
          items={items.map((item) => ({
            ...item,
            onSelect: () => {
              close()
              item.onSelect()
            },
          }))}
        />
      </div>
    </dialog>
  )
}
