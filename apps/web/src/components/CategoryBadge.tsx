import { categoryStyle, type Category } from '@gagyeboo/shared/ledger'

/** 분류를 찾지 못했을 때(이름도 '카테고리 없음'으로 보인다) 그릴 모양 */
const MISSING = { type: 'expense', name: '?', icon: null, color: null } as const

interface Props {
  category: Pick<Category, 'type' | 'name' | 'icon' | 'color'> | undefined
  /** md: 창의 목록 줄(32px), sm: 내역·통계 줄(24px) */
  size?: 'md' | 'sm'
}

/**
 * 분류 도장: 붉은 테두리 네모 안에 이름의 한 글자.
 * 옆에 분류 이름을 늘 함께 쓰므로 화면 읽기에서는 건너뛴다
 */
export function CategoryBadge({ category, size = 'md' }: Props) {
  return (
    <span
      className="category-badge"
      data-size={size}
      aria-hidden="true"
    >
      {categoryStyle(category ?? MISSING).letter}
    </span>
  )
}
