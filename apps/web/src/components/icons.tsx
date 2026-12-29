import type { ReactNode } from 'react'

/** 선으로만 그린 아이콘. 색은 감싼 버튼의 글자색을 따른다 */
function LineIcon({ children }: { children: ReactNode }) {
  return (
    <svg
      width="20"
      height="20"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.75"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      focusable="false"
    >
      {children}
    </svg>
  )
}

export function PencilIcon() {
  return (
    <LineIcon>
      <path d="M4 20h4L18.5 9.5a2.12 2.12 0 0 0-3-3L5 17v3Z" />
      <path d="m13.5 8.5 3 3" />
    </LineIcon>
  )
}

export function TrashIcon() {
  return (
    <LineIcon>
      <path d="M4 7h16" />
      <path d="M9 7V4.5h6V7" />
      <path d="m6 7 1 12a2 2 0 0 0 2 2h6a2 2 0 0 0 2-2l1-12" />
      <path d="M10 11v6M14 11v6" />
    </LineIcon>
  )
}

export function CheckIcon() {
  return (
    <LineIcon>
      <path d="m5 12.5 4.5 4.5L19 7.5" />
    </LineIcon>
  )
}

export function CalendarIcon() {
  return (
    <LineIcon>
      <rect x="3.5" y="5" width="17" height="15.5" rx="2.5" />
      <path d="M3.5 10h17" />
      <path d="M8 3v4M16 3v4" />
    </LineIcon>
  )
}

export function BellIcon() {
  return (
    <LineIcon>
      <path d="M6 16.5V11a6 6 0 0 1 12 0v5.5l1.5 2h-15l1.5-2Z" />
      <path d="M10 21h4" />
    </LineIcon>
  )
}

export function ListIcon() {
  return (
    <LineIcon>
      <path d="M9 6.5h11M9 12h11M9 17.5h11" />
      <path d="M4.5 6.5h.01M4.5 12h.01M4.5 17.5h.01" />
    </LineIcon>
  )
}

export function SearchIcon() {
  return (
    <LineIcon>
      <circle cx="11" cy="11" r="6.5" />
      <path d="m16 16 4.5 4.5" />
    </LineIcon>
  )
}

export function GridIcon() {
  return (
    <LineIcon>
      <path d="M4 4.5h6.5V11H4zM13.5 4.5H20V11h-6.5zM4 13.5h6.5V20H4zM13.5 13.5H20V20h-6.5z" />
    </LineIcon>
  )
}

export function PeopleIcon() {
  return (
    <LineIcon>
      <circle cx="9" cy="8.5" r="3.5" />
      <path d="M2.5 19.5c.4-3.6 3-5.5 6.5-5.5s6.1 1.9 6.5 5.5" />
      <path d="M15.5 5.3a3.5 3.5 0 0 1 0 6.4M18 14.6c2 .8 3.2 2.5 3.5 4.9" />
    </LineIcon>
  )
}

export function RepeatIcon() {
  return (
    <LineIcon>
      <path d="M19.5 11a7.5 7.5 0 0 0-13.6-3.5L4 9.5" />
      <path d="M4 5v4.5h4.5" />
      <path d="M4.5 13a7.5 7.5 0 0 0 13.6 3.5l1.9-2" />
      <path d="M20 19v-4.5h-4.5" />
    </LineIcon>
  )
}

export function PieIcon() {
  return (
    <LineIcon>
      <path d="M10.5 5A7.75 7.75 0 1 0 19 13.5h-8.5V5Z" />
      <path d="M14.5 3.5V9.5h6a6.5 6.5 0 0 0-6-6Z" />
    </LineIcon>
  )
}

export function DownloadIcon() {
  return (
    <LineIcon>
      <path d="M12 4v11M7.5 11 12 15.5 16.5 11M5 20h14" />
    </LineIcon>
  )
}

export function MenuIcon() {
  return (
    <LineIcon>
      <path d="M4 7h16M4 12h16M4 17h16" />
    </LineIcon>
  )
}
