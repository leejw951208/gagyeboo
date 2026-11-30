import { createInsertSchema, createSelectSchema, createUpdateSchema } from 'drizzle-zod'
import { z } from 'zod'
import { categories, transactionType } from './db/schema/categories.js'
import { CATEGORY_NAME_MAX } from './ledger/limits.js'

export { CATEGORY_NAME_MAX }

/** 분류 이름: 앞뒤 공백을 지우고, 글자(코드 포인트) 기준 20자까지. 문구는 화면과 같다 */
const nameField = z
  .string({ error: '분류 이름을 입력하세요.' })
  .trim()
  .min(1, { error: '분류 이름을 입력하세요.' })
  .refine((name) => [...name].length <= CATEGORY_NAME_MAX, {
    error: `분류 이름은 ${CATEGORY_NAME_MAX}자까지 쓸 수 있어요.`,
  })

/** 수입·지출. 분류와 거래 입력이 같이 쓴다 */
export const transactionTypeSchema = z.enum(transactionType.enumValues, {
  error: '수입인지 지출인지 고르세요.',
})

/** API가 돌려주는 분류 */
export const categorySchema = createSelectSchema(categories).omit({ createdAt: true })
export type Category = z.infer<typeof categorySchema>

/** 분류 추가. 수입 분류의 excludeFromTotal은 서버가 false로 저장한다 */
export const createCategorySchema = createInsertSchema(categories, {
  name: nameField,
  type: transactionTypeSchema,
})
  .pick({ type: true, name: true, excludeFromTotal: true })
  .strict()
export type CreateCategoryInput = z.infer<typeof createCategorySchema>

/** 분류 고치기: 이름과 합계 제외만. 하나 이상 보내야 한다 */
// 덮어쓴 필드는 drizzle-zod가 optional로 바꾸지 않으므로 직접 optional을 붙인다
export const updateCategorySchema = createUpdateSchema(categories, { name: nameField.optional() })
  .pick({ name: true, excludeFromTotal: true })
  .strict()
  .refine((input) => input.name !== undefined || input.excludeFromTotal !== undefined, {
    error: '바꿀 내용을 보내세요.',
  })
export type UpdateCategoryInput = z.infer<typeof updateCategorySchema>
