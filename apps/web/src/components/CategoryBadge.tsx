import { categoryStyle, type Category } from '@gagyeboo/shared/ledger'

/** 분류를 찾지 못했을 때(이름도 '카테고리 없음'으로 보인다) 그릴 모양 */
const MISSING = { type: 'expense', name: '?', icon: null, color: null } as const

interface Props {
  category: Pick<Category, 'type' | 'name' | 'icon' | 'color'> | undefined
  /** md: 내역·휴지통·반복·분류 줄(36px), sm: 작은 목록(24px) */
  size?: 'md' | 'sm'
}

/**
 * 분류 뱃지: 분류 색을 옅게 깐 동그라미 안에 아이콘(없으면 이름 첫 글자).
 * 옆에 분류 이름을 늘 함께 쓰므로 화면 읽기에서는 건너뛴다
 */
export function CategoryBadge({ category, size = 'md' }: Props) {
  const style = categoryStyle(category ?? MISSING)
  return (
    <span
      className="category-badge"
      data-size={size}
      data-cat-color={style.color}
      data-letter={style.icon === null}
      aria-hidden="true"
    >
      {style.icon ?? style.letter}
    </span>
  )
}
