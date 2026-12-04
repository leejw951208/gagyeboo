import { describe, expect, it } from 'vitest'
import { DEFAULT_CATEGORIES } from '../defaultCategories.js'
import {
  CATEGORY_COLORS,
  CATEGORY_ICONS,
  categoryStyle,
  isCategoryColor,
  isCategoryIcon,
} from './categoryStyle.js'
import type { Category } from './types.js'

const category = (fields: Partial<Category> & Pick<Category, 'type' | 'name'>) => ({
  icon: null,
  color: null,
  ...fields,
})

describe('고를 수 있는 아이콘·색', () => {
  it('색은 11가지 키다', () => {
    expect(CATEGORY_COLORS).toEqual([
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
    ])
  })

  it('아이콘은 48개 안팎이고 겹치지 않는다', () => {
    expect(CATEGORY_ICONS.length).toBeGreaterThanOrEqual(40)
    expect(CATEGORY_ICONS.length).toBeLessThanOrEqual(56)
    expect(new Set(CATEGORY_ICONS).size).toBe(CATEGORY_ICONS.length)
  })

  it('목록 안의 값만 맞다고 본다', () => {
    expect(isCategoryIcon('🍚')).toBe(true)
    expect(isCategoryIcon('🍽️')).toBe(true)
    // 이모지 변형 선택자(FE0F)가 빠진 글자는 목록의 것과 다르다
    expect(isCategoryIcon('🍽')).toBe(false)
    expect(isCategoryIcon('밥')).toBe(false)
    expect(isCategoryIcon('')).toBe(false)
    expect(isCategoryIcon(null)).toBe(false)
    expect(isCategoryIcon(1)).toBe(false)
    expect(isCategoryColor('red')).toBe(true)
    expect(isCategoryColor('Red')).toBe(false)
    expect(isCategoryColor('#ff0000')).toBe(false)
    expect(isCategoryColor(undefined)).toBe(false)
  })
})

describe('categoryStyle', () => {
  it('값이 없으면 기본 분류 이름표의 아이콘·색', () => {
    expect(categoryStyle(category({ type: 'expense', name: '식비' }))).toEqual({
      icon: '🍚',
      letter: '식',
      color: 'orange',
    })
    expect(categoryStyle(category({ type: 'expense', name: '저축' }))).toMatchObject({
      icon: '🐷',
      color: 'green',
    })
    // 분배를 시작하면 생기는 지출 분류
    expect(categoryStyle(category({ type: 'expense', name: '투자' }))).toMatchObject({
      icon: '📈',
      color: 'indigo',
    })
  })

  it('같은 이름이어도 수입·지출에 따라 기본 모양이 다르다', () => {
    expect(categoryStyle(category({ type: 'expense', name: '용돈' }))).toMatchObject({
      icon: '💸',
      color: 'amber',
    })
    expect(categoryStyle(category({ type: 'income', name: '용돈' }))).toMatchObject({
      icon: '🎁',
      color: 'pink',
    })
    expect(categoryStyle(category({ type: 'expense', name: '기타' }))).toMatchObject({ icon: '📦' })
    expect(categoryStyle(category({ type: 'income', name: '기타' }))).toMatchObject({ icon: '➕' })
    // 수입에 '식비'가 있어도 지출 이름표를 쓰지 않는다
    expect(categoryStyle(category({ type: 'income', name: '식비' }))).toEqual({
      icon: null,
      letter: '식',
      color: 'gray',
    })
  })

  it('기본 분류는 모두 이름표가 있고, 이름표의 아이콘은 모두 고를 수 있는 목록에 있다', () => {
    for (const c of DEFAULT_CATEGORIES) {
      const style = categoryStyle(category(c))
      expect(style.icon, c.name).not.toBeNull()
      expect(isCategoryIcon(style.icon), c.name).toBe(true)
      expect(isCategoryColor(style.color), c.name).toBe(true)
    }
    for (const name of ['투자', '용돈']) {
      expect(isCategoryIcon(categoryStyle(category({ type: 'expense', name })).icon)).toBe(true)
    }
  })

  it('이름표에 없는 분류는 아이콘 없이 이름 첫 글자, 색은 gray', () => {
    expect(categoryStyle(category({ type: 'expense', name: '반려동물' }))).toEqual({
      icon: null,
      letter: '반',
      color: 'gray',
    })
    // 첫 글자는 코드 포인트 기준, 영문은 대문자로
    expect(categoryStyle(category({ type: 'expense', name: '😀간식' })).letter).toBe('😀')
    expect(categoryStyle(category({ type: 'expense', name: 'coffee' })).letter).toBe('C')
  })

  it('고른 값이 있으면 그 값을 쓴다. 아이콘·색은 따로 정한다', () => {
    expect(
      categoryStyle(category({ type: 'expense', name: '식비', icon: '🍜', color: 'red' })),
    ).toEqual({ icon: '🍜', letter: '식', color: 'red' })
    // 아이콘만 고르면 색은 기본(이름표 또는 gray)
    expect(categoryStyle(category({ type: 'expense', name: '식비', icon: '🍜' }))).toMatchObject({
      icon: '🍜',
      color: 'orange',
    })
    expect(categoryStyle(category({ type: 'expense', name: '반려동물', icon: '🐶' }))).toMatchObject({
      icon: '🐶',
      color: 'gray',
    })
    // 색만 고르면 아이콘은 기본(이름표 또는 첫 글자)
    expect(categoryStyle(category({ type: 'expense', name: '반려동물', color: 'teal' }))).toEqual({
      icon: null,
      letter: '반',
      color: 'teal',
    })
  })

  it('이름을 바꾸면 기본 모양도 따라간다(고른 값은 그대로)', () => {
    expect(categoryStyle(category({ type: 'expense', name: '식료품' }))).toMatchObject({
      icon: null,
      color: 'gray',
    })
    expect(
      categoryStyle(category({ type: 'expense', name: '식료품', icon: '🍚', color: 'orange' })),
    ).toMatchObject({ icon: '🍚', color: 'orange' })
  })
})
