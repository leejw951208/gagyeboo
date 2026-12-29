import { createInsertSchema } from 'drizzle-zod'
import { z } from 'zod'
import { people } from './db/schema/people.js'

// 빈 이름·길이·겹치는 이름은 장부 코어가 본다. 여기서는 모양만 본다
const nameField = z.string({ error: '이름을 입력하세요.' })

/** 사람 추가 */
export const createPersonSchema = createInsertSchema(people, { name: nameField }).pick({ name: true }).strict()
export type CreatePersonBody = z.infer<typeof createPersonSchema>

/** 사람 고치기: 이름, 목록에서 빼기(hidden: true)·다시 추가(false). 하나 이상 보내야 한다 */
export const updatePersonSchema = z
  .object({ name: nameField.optional(), hidden: z.boolean({ error: '목록에서 뺄지 확인하세요.' }).optional() })
  .strict()
  .refine((input) => Object.values(input).some((value) => value !== undefined), { error: '바꿀 내용을 보내세요.' })
export type UpdatePersonBody = z.infer<typeof updatePersonSchema>
