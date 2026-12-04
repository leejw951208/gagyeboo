import type { Category, TransactionType } from './types.js'

// 분류 아이콘·색(docs/superpowers/specs/2026-12-04-category-style-design.md).
// 서버 검증(장부 코어·요청 스키마)과 화면 고르기가 이 목록 한 벌을 쓴다.
// 색은 키로 저장하고 실제 색값은 화면(apps/web/src/styles.css)이 정한다.
// zod를 끌어오지 않는 곳에 두어 화면 번들이 가볍다

/** 고를 수 있는 색 키. 화면의 고르기 순서도 이 순서다 */
export const CATEGORY_COLORS = [
  'red',
  'orange',
  'amber',
  'green',
  'teal',
  'sky',
  'blue',
  'indigo',
  'purple',
  'pink',
  'gray',
] as const

export type CategoryColor = (typeof CATEGORY_COLORS)[number]

/**
 * 고를 수 있는 아이콘(살림에 쓰는 이모지). 화면의 고르기 순서도 이 순서다.
 * 기본 분류 이름표(아래 DEFAULT_STYLES)의 아이콘은 모두 여기 있어야 한다.
 * 변형 선택자(FE0F)까지 같은 글자여야 같은 아이콘이다
 */
export const CATEGORY_ICONS: readonly string[] = [
  // 음식·카페·장보기
  '🍚',
  '🍽️',
  '🍜',
  '🍔',
  '🍺',
  '☕',
  '🛒',
  '🧺',
  // 교통
  '🚌',
  '🚇',
  '🚗',
  '⛽',
  // 집·통신
  '🏠',
  '💡',
  '📱',
  '💻',
  // 병원
  '💊',
  '🏥',
  // 옷·쇼핑
  '👕',
  '👟',
  '🛍️',
  // 여가·교육
  '🎬',
  '🎮',
  '📚',
  // 선물·경조사
  '🎁',
  '💐',
  // 저축·투자·돈
  '🐷',
  '🏦',
  '📈',
  '💰',
  '💵',
  '💸',
  '💳',
  // 아이·반려동물
  '👶',
  '🧸',
  '🐶',
  '🐱',
  // 여행·운동·미용
  '✈️',
  '🧳',
  '🏃',
  '⚽',
  '💇',
  '💄',
  // 구독·보험·세금
  '📺',
  '🛡️',
  '🧾',
  // 기타
  '📦',
  '➕',
]

export const CATEGORY_ICON_ERROR = '아이콘을 목록에서 고르세요.'
export const CATEGORY_COLOR_ERROR = '색을 목록에서 고르세요.'

const ICONS = new Set(CATEGORY_ICONS)
const COLORS = new Set<string>(CATEGORY_COLORS)

export const isCategoryIcon = (value: unknown): value is string =>
  typeof value === 'string' && ICONS.has(value)

export const isCategoryColor = (value: unknown): value is CategoryColor =>
  typeof value === 'string' && COLORS.has(value)

/** 기본 분류 이름표: 이름이 같으면 이 모양을 기본으로 쓴다. 투자·용돈(지출)은 분배를 시작하면 생긴다 */
const DEFAULT_STYLES: Record<TransactionType, Record<string, { icon: string; color: CategoryColor }>> = {
  expense: {
    식비: { icon: '🍚', color: 'orange' },
    외식: { icon: '🍽️', color: 'red' },
    생활: { icon: '🧺', color: 'teal' },
    교통: { icon: '🚌', color: 'sky' },
    '주거·관리비': { icon: '🏠', color: 'indigo' },
    통신: { icon: '📱', color: 'blue' },
    의료: { icon: '💊', color: 'pink' },
    쇼핑: { icon: '🛍️', color: 'purple' },
    '문화·여가': { icon: '🎬', color: 'amber' },
    교육: { icon: '📚', color: 'green' },
    경조사: { icon: '💐', color: 'pink' },
    저축: { icon: '🐷', color: 'green' },
    기타: { icon: '📦', color: 'gray' },
    투자: { icon: '📈', color: 'indigo' },
    용돈: { icon: '💸', color: 'amber' },
  },
  income: {
    급여: { icon: '💰', color: 'blue' },
    부수입: { icon: '💵', color: 'green' },
    용돈: { icon: '🎁', color: 'pink' },
    기타: { icon: '➕', color: 'gray' },
  },
}

/** 화면에 그릴 분류 모양 */
export interface CategoryStyle {
  /** 고른 아이콘, 없으면 기본 분류 이름표의 아이콘. 둘 다 없으면 null(뱃지는 letter를 쓴다) */
  icon: string | null
  /** 이름 첫 글자(코드 포인트 기준, 영문은 대문자) */
  letter: string
  /** 고른 색, 없으면 기본 분류 이름표의 색, 둘 다 없으면 gray */
  color: CategoryColor
}

/**
 * 분류의 아이콘·색. 저장된 값(null이면 '기본 모양')이 있으면 그 값, 없으면 이름표로 정한 기본 모양.
 * 직접 만든 분류처럼 이름표에 없으면 아이콘 대신 이름 첫 글자, 색은 gray
 */
export function categoryStyle(
  category: Pick<Category, 'type' | 'name' | 'icon' | 'color'>,
): CategoryStyle {
  const name = category.name.trim()
  // 이름표는 그 객체에 직접 있는 이름만 본다('constructor' 같은 이름이 걸리지 않게)
  const table = DEFAULT_STYLES[category.type]
  const preset = Object.hasOwn(table, name) ? table[name] : undefined
  return {
    icon: category.icon ?? preset?.icon ?? null,
    letter: ([...name][0] ?? '').toUpperCase(),
    color: category.color ?? preset?.color ?? 'gray',
  }
}
