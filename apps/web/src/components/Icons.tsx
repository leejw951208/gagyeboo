import type { ReactNode } from 'react'

// 화면에서 쓰는 선 아이콘. 글자 옆에서 뜻을 거드는 용도라 모두 aria-hidden이다.

interface IconProps {
  size?: number
}

function Svg({ size = 20, children }: IconProps & { children: ReactNode }) {
  return (
    <svg
      viewBox="0 0 20 20"
      width={size}
      height={size}
      aria-hidden="true"
      focusable="false"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      {children}
    </svg>
  )
}

export function ChevronIcon({ direction, size }: IconProps & { direction: 'left' | 'right' }) {
  return (
    <Svg size={size}>
      <path d={direction === 'left' ? 'M12.5 4.5 7 10l5.5 5.5' : 'M7.5 4.5 13 10l-5.5 5.5'} />
    </Svg>
  )
}

export function PlusIcon({ size }: IconProps) {
  return (
    <Svg size={size}>
      <path d="M10 4v12M4 10h12" strokeWidth="2" />
    </Svg>
  )
}

export function CloseIcon({ size }: IconProps) {
  return (
    <Svg size={size}>
      <path d="m5 5 10 10M15 5 5 15" />
    </Svg>
  )
}

export function DownloadIcon({ size }: IconProps) {
  return (
    <Svg size={size}>
      <path d="M10 3.5v9M6.5 9 10 12.5 13.5 9M4 15.5h12" />
    </Svg>
  )
}

/** 지난달 대비 증감. 위·아래 방향만 나타낸다 */
export function TrendIcon({ direction, size = 14 }: IconProps & { direction: 'up' | 'down' }) {
  return (
    <Svg size={size}>
      <path
        d={
          direction === 'up' ? 'M10 15.5v-11M5.5 9 10 4.5 14.5 9' : 'M10 4.5v11M5.5 11l4.5 4.5 4.5-4.5'
        }
        strokeWidth="2.2"
      />
    </Svg>
  )
}

/** 장부 표시: 줄 그은 종이 위에 도장 */
export function BrandMark({ size = 22 }: IconProps) {
  return (
    <svg viewBox="0 0 24 24" width={size} height={size} aria-hidden="true" focusable="false">
      <rect x="1" y="1" width="22" height="22" rx="5" fill="var(--page)" stroke="var(--line-mid)" />
      <path
        d="M5.5 8h13M5.5 12h13M5.5 16h6"
        stroke="var(--ink)"
        strokeWidth="1.6"
        strokeLinecap="round"
      />
      <circle cx="16.5" cy="16.5" r="4.2" fill="var(--moss)" />
      <circle
        cx="16.5"
        cy="16.5"
        r="2.7"
        fill="none"
        stroke="var(--on-moss)"
        strokeOpacity="0.8"
        strokeWidth="1"
      />
    </svg>
  )
}
