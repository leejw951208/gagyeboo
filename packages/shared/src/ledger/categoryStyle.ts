import type { Category, TransactionType } from './types.js'

// 분류 표시 글자·색(docs/superpowers/specs/2026-12-29-paper-ledger-design.md).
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

export const CATEGORY_ICON_ERROR = '표시 글자를 이름에서 고르세요.'
export const CATEGORY_COLOR_ERROR = '색을 목록에서 고르세요.'

const COLORS = new Set<string>(CATEGORY_COLORS)

/** 표시 글자의 모양: 글자(코드 포인트) 하나. 그 이름의 글자인지는 장부 코어가 categoryLetters로 본다 */
export const isCategoryIcon = (value: unknown): value is string =>
  typeof value === 'string' && [...value].length === 1

/** 이름에서 고를 수 있는 표시 글자(겹치지 않게, 영문은 대문자). 글자·숫자가 없는 이름은 첫 글자 하나 */
export function categoryLetters(name: string): string[] {
  const chars = [...name.trim().toUpperCase()]
  const letters = chars.filter((c) => /[\p{L}\p{N}]/u.test(c))
  return [...new Set(letters.length > 0 ? letters : chars.slice(0, 1))]
}

export const isCategoryColor = (value: unknown): value is CategoryColor =>
  typeof value === 'string' && COLORS.has(value)

/** 기본 분류 이름표: 이름이 같으면 이 색을 기본으로 쓴다. 투자·용돈(지출)은 분배를 시작하면 생긴다 */
const DEFAULT_COLORS: Record<TransactionType, Record<string, CategoryColor>> = {
  expense: {
    식비: 'orange',
    외식: 'red',
    생활: 'teal',
    교통: 'sky',
    '주거·관리비': 'indigo',
    통신: 'blue',
    의료: 'pink',
    쇼핑: 'purple',
    '문화·여가': 'amber',
    교육: 'green',
    경조사: 'pink',
    저축: 'green',
    기타: 'gray',
    투자: 'indigo',
    용돈: 'amber',
  },
  income: {
    급여: 'blue',
    부수입: 'green',
    용돈: 'pink',
    기타: 'gray',
  },
}

/** 첫 글자가 다른 기본 분류와 겹쳐 다른 글자를 쓰는 분류(교통의 '교') */
const DEFAULT_LETTERS: Record<string, string> = { 교육: '육' }

/** 화면에 그릴 분류 모양 */
export interface CategoryStyle {
  /** 도장에 찍을 글자. 고른 글자가 지금 이름에 있으면 그 글자, 아니면 기본 글자(대개 첫 글자) */
  letter: string
  /** 고른 색, 없으면 기본 분류 이름표의 색, 둘 다 없으면 gray */
  color: CategoryColor
}

/**
 * 분류의 표시 글자·색. 저장된 글자가 이름에 없으면(이름을 바꿨거나 예전에 고른 이모지) 기본 글자로 돌아간다.
 */
export function categoryStyle(
  category: Pick<Category, 'type' | 'name' | 'icon' | 'color'>,
): CategoryStyle {
  const name = category.name.trim()
  const letters = categoryLetters(name)
  const chosen = category.icon !== null && letters.includes(category.icon) ? category.icon : null
  // 이름표는 그 객체에 직접 있는 이름만 본다('constructor' 같은 이름이 걸리지 않게)
  const own = <T>(table: Record<string, T>) => (Object.hasOwn(table, name) ? table[name] : undefined)
  return {
    letter: chosen ?? own(DEFAULT_LETTERS) ?? letters[0] ?? '',
    color: category.color ?? own(DEFAULT_COLORS[category.type]) ?? 'gray',
  }
}
