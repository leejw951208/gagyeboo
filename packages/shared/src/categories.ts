import { createInsertSchema, createSelectSchema, createUpdateSchema } from 'drizzle-zod'
import { z } from 'zod'
import { categories, transactionType } from './db/schema/categories.js'
import { CATEGORY_LIMIT_ERROR } from './ledger/categoryLimit.js'
import {
  CATEGORY_COLORS,
  CATEGORY_COLOR_ERROR,
  CATEGORY_ICON_ERROR,
  isCategoryIcon,
} from './ledger/categoryStyle.js'
import { CATEGORY_NAME_MAX } from './ledger/limits.js'
import { MAX_AMOUNT } from './ledger/money.js'

export { CATEGORY_NAME_MAX }

/** 분류 이름: 앞뒤 공백을 지우고, 글자(코드 포인트) 기준 20자까지. 문구는 화면과 같다 */
const nameField = z
  .string({ error: '카테고리 이름을 입력하세요.' })
  .trim()
  .min(1, { error: '카테고리 이름을 입력하세요.' })
  .refine((name) => [...name].length <= CATEGORY_NAME_MAX, {
    error: `카테고리 이름은 ${CATEGORY_NAME_MAX}자까지 쓸 수 있어요.`,
  })

/** 분류 아이콘: 고를 수 있는 목록(CATEGORY_ICONS) 안의 이모지만. 문구는 장부 코어와 같다 */
const iconField = z
  .string({ error: CATEGORY_ICON_ERROR })
  .refine(isCategoryIcon, { error: CATEGORY_ICON_ERROR })

/** 분류 월 한도: 1원 이상 정수, 금액 상한 이하. 문구는 장부 코어와 같다(수입 분류인지는 장부 코어가 본다) */
const monthlyLimitField = z
  .number({ error: CATEGORY_LIMIT_ERROR })
  .int({ error: CATEGORY_LIMIT_ERROR })
  .min(1, { error: CATEGORY_LIMIT_ERROR })
  .max(MAX_AMOUNT, { error: CATEGORY_LIMIT_ERROR })

/** 분류 색 키: 고를 수 있는 목록(CATEGORY_COLORS) 안의 키만 */
export const categoryColorSchema = z.enum(CATEGORY_COLORS, { error: CATEGORY_COLOR_ERROR })

/** 수입·지출. 분류와 거래 입력이 같이 쓴다 */
export const transactionTypeSchema = z.enum(transactionType.enumValues, {
  error: '수입인지 지출인지 고르세요.',
})

/** API가 돌려주는 분류. 아이콘·색이 null이면 기본 모양, 월 한도가 null이면 한도 없음 */
export const categorySchema = createSelectSchema(categories, {
  color: categoryColorSchema.nullable(),
}).omit({ createdAt: true })
export type Category = z.infer<typeof categorySchema>

/** 분류 추가. 수입 분류의 excludeFromTotal은 서버가 false로 저장한다. 아이콘·색·한도는 받지 않는다(기본 모양·한도 없음으로 시작) */
export const createCategorySchema = createInsertSchema(categories, {
  name: nameField,
  type: transactionTypeSchema,
})
  .pick({ type: true, name: true, excludeFromTotal: true })
  .strict()
export type CreateCategoryInput = z.infer<typeof createCategorySchema>

/**
 * 분류 고치기: 이름·합계 제외·아이콘·색·월 한도. 하나 이상 보내야 한다.
 * 아이콘·색은 null로 기본 모양으로 되돌리고, 한도는 null로 지운다
 */
// 덮어쓴 필드는 drizzle-zod가 optional·nullable로 바꾸지 않으므로 직접 붙인다
export const updateCategorySchema = createUpdateSchema(categories, {
  name: nameField.optional(),
  icon: iconField.nullable().optional(),
  color: categoryColorSchema.nullable().optional(),
  monthlyLimit: monthlyLimitField.nullable().optional(),
})
  .pick({ name: true, excludeFromTotal: true, icon: true, color: true, monthlyLimit: true })
  .strict()
  .refine((input) => Object.values(input).some((value) => value !== undefined), {
    error: '바꿀 내용을 보내세요.',
  })
export type UpdateCategoryInput = z.infer<typeof updateCategorySchema>
