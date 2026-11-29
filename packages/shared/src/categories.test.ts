import { describe, expect, it } from 'vitest'
import { createCategorySchema, updateCategorySchema } from './categories.js'
import { DEFAULT_CATEGORIES } from './defaultCategories.js'

const firstMessage = (result: { success: boolean; error?: { issues: { message: string }[] } }) =>
  result.error?.issues[0]?.message

describe('분류 추가 검증', () => {
  it('이름 앞뒤 공백을 지운다', () => {
    expect(createCategorySchema.parse({ type: 'expense', name: '  커피 ' }).name).toBe('커피')
  })

  it('빈 이름, 21자, 잘못된 유형, 모르는 필드는 막는다', () => {
    expect(firstMessage(createCategorySchema.safeParse({ type: 'expense', name: '   ' }))).toBe(
      '분류 이름을 입력하세요.',
    )
    expect(
      firstMessage(createCategorySchema.safeParse({ type: 'expense', name: '가'.repeat(21) })),
    ).toBe('분류 이름은 20자까지 쓸 수 있어요.')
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
    expect(updateCategorySchema.safeParse({}).success).toBe(false)
    expect(updateCategorySchema.safeParse({ excludeFromTotal: true }).success).toBe(true)
    expect(updateCategorySchema.parse({ name: ' 외식 ' }).name).toBe('외식')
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
