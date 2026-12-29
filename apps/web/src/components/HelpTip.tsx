import { useId, type ReactNode } from 'react'

interface Props {
  /** 버튼 이름(화면 낭독기가 읽는다). 예: '고정비 설명' */
  label: string
  /** 뜨는 설명 */
  children: ReactNode
}

/**
 * 제목·줄 이름 옆의 작은 '?'. 마우스를 올리거나 키보드로 고르면 아래에 설명이 뜬다(CSS :hover·:focus-within).
 * 설명은 버튼의 aria-describedby로 이어 화면 낭독기도 읽는다
 */
export function HelpTip({ label, children }: Props) {
  const id = useId()
  return (
    <span className="help-tip">
      <button type="button" className="help-tip-button" aria-label={label} aria-describedby={id}>
        ?
      </button>
      <span role="tooltip" id={id} className="help-tip-text">
        {children}
      </span>
    </span>
  )
}
