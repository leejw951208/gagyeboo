import { describe, expect, it } from 'vitest'
import { categorySchema, createCategorySchema, updateCategorySchema } from './categories.js'
import { DEFAULT_CATEGORIES } from './defaultCategories.js'

const firstMessage = (result: { success: boolean; error?: { issues: { message: string }[] } }) =>
  result.error?.issues[0]?.message

describe('분류 추가 검증', () => {
  it('이름 앞뒤 공백을 지운다', () => {
    expect(createCategorySchema.parse({ type: 'expense', name: '  커피 ' }).name).toBe('커피')
  })

  it('빈 이름, 21자, 잘못된 유형, 모르는 필드는 막는다', () => {
    expect(firstMessage(createCategorySchema.safeParse({ type: 'expense', name: '   ' }))).toBe(
      '카테고리 이름을 입력하세요.',
    )
    expect(
      firstMessage(createCategorySchema.safeParse({ type: 'expense', name: '가'.repeat(21) })),
    ).toBe('카테고리 이름은 20자까지 쓸 수 있어요.')
    expect(firstMessage(createCategorySchema.safeParse({ type: 'transfer', name: '이체' }))).toBe(
      '수입인지 지출인지 고르세요.',
    )
    expect(createCategorySchema.safeParse({ type: 'expense', name: '커피', color: 'red' }).success).toBe(
      false,
    )
  })

  it('길이는 글자(코드 포인트) 기준이다', () => {
    expect(createCategorySchema.safeParse({ type: 'expense', name: '😀'.repeat(20) }).success).toBe(true)
  })
})

describe('분류 고치기 검증', () => {
  it('하나 이상 바꿔야 한다', () => {
    expect(firstMessage(updateCategorySchema.safeParse({}))).toBe('바꿀 내용을 보내세요.')
    expect(updateCategorySchema.safeParse({ excludeFromTotal: true }).success).toBe(true)
    expect(updateCategorySchema.parse({ name: ' 외식 ' }).name).toBe('외식')
  })

  it('아이콘·색을 바꾸거나 null로 기본 모양으로 되돌린다', () => {
    expect(updateCategorySchema.parse({ icon: '🍜' })).toEqual({ icon: '🍜' })
    expect(updateCategorySchema.parse({ color: 'teal' })).toEqual({ color: 'teal' })
    expect(updateCategorySchema.parse({ icon: null, color: null })).toEqual({ icon: null, color: null })
    // null만 보내도 바꿀 내용이 있는 것이다
    expect(updateCategorySchema.safeParse({ icon: null }).success).toBe(true)
  })

  it('월 한도를 두거나 null로 지운다', () => {
    expect(updateCategorySchema.parse({ monthlyLimit: 300_000 })).toEqual({ monthlyLimit: 300_000 })
    expect(updateCategorySchema.parse({ monthlyLimit: null })).toEqual({ monthlyLimit: null })
    expect(updateCategorySchema.parse({ monthlyLimit: 1 })).toEqual({ monthlyLimit: 1 })
    expect(updateCategorySchema.parse({ monthlyLimit: 2_147_483_647 })).toEqual({ monthlyLimit: 2_147_483_647 })
    expect(
      updateCategorySchema.parse({ name: '외식', excludeFromTotal: false, monthlyLimit: 100_000 }),
    ).toEqual({ name: '외식', excludeFromTotal: false, monthlyLimit: 100_000 })
  })

  it('1원 이상 정수가 아닌 한도는 장부 코어와 같은 문구로 막는다', () => {
    for (const monthlyLimit of [0, -1, 1.5, 2_147_483_648, '300000', true]) {
      expect(firstMessage(updateCategorySchema.safeParse({ monthlyLimit })), String(monthlyLimit)).toBe(
        '한도는 1원 이상 정수로 입력하세요.',
      )
    }
  })

  it('목록 밖의 아이콘·색은 화면과 같은 문구로 막는다', () => {
    for (const icon of ['밥', '', '🍽', 1, true]) {
      expect(firstMessage(updateCategorySchema.safeParse({ icon })), String(icon)).toBe(
        '아이콘을 목록에서 고르세요.',
      )
    }
    for (const color of ['Red', 'crimson', '#ff0000', 0]) {
      expect(firstMessage(updateCategorySchema.safeParse({ color })), String(color)).toBe(
        '색을 목록에서 고르세요.',
      )
    }
  })
})

describe('분류 응답', () => {
  it('아이콘·색·한도 칸이 있다(null이면 기본 모양·한도 없음)', () => {
    const category = {
      id: '3f1c9a3e-8a0a-4a4f-9f5e-1c2b3d4e5f60',
      type: 'expense',
      name: '식비',
      sortOrder: 0,
      excludeFromTotal: false,
    }
    const style = { icon: null, color: null, monthlyLimit: null }
    expect(categorySchema.safeParse({ ...category, ...style }).success).toBe(true)
    expect(categorySchema.safeParse({ ...category, ...style, icon: '🍚', color: 'orange' }).success).toBe(true)
    expect(categorySchema.safeParse({ ...category, ...style, icon: '🍚', color: 'crimson' }).success).toBe(false)
    // 한도 칸(null이면 한도 없음)
    expect(categorySchema.safeParse({ ...category, ...style, monthlyLimit: 300_000 }).success).toBe(true)
    expect(categorySchema.safeParse({ ...category, icon: null, color: null }).success).toBe(false)
  })
})

describe('기본 분류', () => {
  it('화면의 기본 분류와 같다', () => {
    const expense = DEFAULT_CATEGORIES.filter((c) => c.type === 'expense')
    const income = DEFAULT_CATEGORIES.filter((c) => c.type === 'income')
    expect(expense).toHaveLength(13)
    expect(income).toHaveLength(4)
    expect(expense[0].name).toBe('식비')
    expect(expense.at(-1)?.name).toBe('기타')
    expect(DEFAULT_CATEGORIES.filter((c) => c.excludeFromTotal).map((c) => c.name)).toEqual(['저축'])
    expect(expense.map((c) => c.sortOrder)).toEqual(expense.map((_, i) => i))
    expect(income.map((c) => c.sortOrder)).toEqual([0, 1, 2, 3])
  })
})

describe('기본 검증 문구', () => {
  it('필드 문구가 없는 오류도 한국어다', async () => {
    await import('./index.js')
    const result = createCategorySchema.safeParse({ type: 'expense', name: '커피', excludeFromTotal: 'yes' })
    expect(firstMessage(result)).toMatch(/잘못된 입력/)
  })
})
