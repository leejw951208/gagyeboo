import { describe, expect, it } from 'vitest'
import { DEFAULT_CATEGORIES } from '../defaultCategories.js'
import {
  CATEGORY_COLORS,
  categoryLetters,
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

  it('표시 글자는 이름의 글자·숫자이고 겹치지 않는다', () => {
    expect(categoryLetters('주거·관리비')).toEqual(['주', '거', '관', '리', '비'])
    expect(categoryLetters('coffee')).toEqual(['C', 'O', 'F', 'E'])
    expect(categoryLetters('😀간식')).toEqual(['간', '식'])
    expect(categoryLetters('😀')).toEqual(['😀'])
  })

  it('글자 하나와 목록 안의 색만 맞다고 본다', () => {
    expect(isCategoryIcon('식')).toBe(true)
    expect(isCategoryIcon('식비')).toBe(false)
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
  const style = (fields: Partial<Category> & Pick<Category, 'type' | 'name'>) =>
    categoryStyle(category(fields))

  it('기본은 이름 첫 글자와 이름표의 색이고, 교육만 교통과 겹치지 않게 육이다', () => {
    expect(style({ type: 'expense', name: '식비' })).toEqual({ letter: '식', color: 'orange' })
    expect(style({ type: 'expense', name: '교통' }).letter).toBe('교')
    expect(style({ type: 'expense', name: '교육' }).letter).toBe('육')
    expect(style({ type: 'expense', name: '반려동물' })).toEqual({ letter: '반', color: 'gray' })
    expect(style({ type: 'expense', name: 'coffee' }).letter).toBe('C')
  })

  it('같은 이름이어도 수입·지출에 따라 기본 색이 다르다', () => {
    expect(style({ type: 'expense', name: '용돈' }).color).toBe('amber')
    expect(style({ type: 'income', name: '용돈' }).color).toBe('pink')
    expect(style({ type: 'income', name: '식비' }).color).toBe('gray')
  })

  it('기본 분류끼리는 같은 유형에서 글자가 겹치지 않는다', () => {
    for (const type of ['expense', 'income'] as const) {
      const letters = DEFAULT_CATEGORIES.filter((c) => c.type === type).map((c) => style(c).letter)
      expect(new Set(letters).size).toBe(letters.length)
    }
  })

  it('고른 글자와 색을 따로 쓴다', () => {
    expect(style({ type: 'expense', name: '식비', icon: '비' })).toEqual({ letter: '비', color: 'orange' })
    expect(style({ type: 'expense', name: '식비', color: 'red' })).toEqual({ letter: '식', color: 'red' })
  })

  it('예전에 고른 이모지나 이름을 바꿔 없어진 글자는 기본 글자로 돌아간다', () => {
    expect(style({ type: 'expense', name: '식비', icon: '🍜' }).letter).toBe('식')
    expect(style({ type: 'expense', name: '배달', icon: '외' }).letter).toBe('배')
  })
})
