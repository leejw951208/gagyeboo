import { createInsertSchema, createUpdateSchema } from 'drizzle-zod'
import { z } from 'zod'
import { transactionTypeSchema } from './categories.js'
import { allocations } from './db/schema/allocations.js'
import { recurringFrequency, recurringRules } from './db/schema/recurring.js'
import { transactions } from './db/schema/transactions.js'
import { isValidIsoDate } from './ledger/date.js'

// 장부 API 요청 검증. 모양(타입·필수 여부·정수 여부)만 본다.
// 금액 범위, 분류가 있는지, 날짜가 달력에 있는지 같은 의미 검증은 장부 코어가 해서 화면과 같은 문구가 나온다.
// 모양이 틀렸을 때도 화면에 그대로 보여 줄 수 있게, 장부 코어가 같은 칸에 쓰는 문구를 쓴다

const DATE_ERROR = '날짜를 확인하세요.'
const AMOUNT_ERROR = '금액을 1원 이상 정수로 입력하세요.'

/** 경로의 날짜(YYYY-MM-DD). 달력에 있는 날만 */
export const isoDateSchema = z
  .string({ error: DATE_ERROR })
  .refine(isValidIsoDate, { error: DATE_ERROR })

/** 경로·쿼리·본문의 달(YYYY-MM). 1~12월만 */
export const yearMonthSchema = z
  .string({ error: DATE_ERROR })
  .regex(/^\d{4}-(0[1-9]|1[0-2])$/, { error: DATE_ERROR })

/** 거래 입력: 추가·고치기·반복 '이 내역만'. 결제수단·메모는 빠지면 null */
export const transactionInputSchema = createInsertSchema(transactions, {
  type: transactionTypeSchema,
  amount: z.number({ error: AMOUNT_ERROR }).int({ error: AMOUNT_ERROR }),
  date: z.string({ error: DATE_ERROR }),
  // DB 열은 uuid지만, 없는 분류와 같은 문구가 나오게 모양은 문자열만 본다
  categoryId: z.string({ error: '분류를 고르세요.' }),
  paymentMethod: z.string().nullable().default(null),
  memo: z.string().nullable().default(null),
})
  .pick({ type: true, amount: true, date: true, categoryId: true, paymentMethod: true, memo: true })
  .strict()
export type TransactionInputBody = z.infer<typeof transactionInputSchema>

/** 반복 회차의 내용(날짜 제외): '이후 모두', 반복 고치기 */
export const ruleContentSchema = transactionInputSchema.omit({ date: true })

/** 반복 항목 만들기. 첫 회차 날짜는 transaction.date. 종료는 빠지면 계속(null) */
export const newRecurringRuleSchema = createInsertSchema(recurringRules, {
  frequency: z.enum(recurringFrequency.enumValues, { error: '반복 주기를 고르세요.' }),
  endMonth: yearMonthSchema.nullable().default(null),
})
  .pick({ frequency: true, endMonth: true })
  .extend({ transaction: transactionInputSchema })
  .strict()
export type NewRecurringRuleBody = z.infer<typeof newRecurringRuleSchema>

/**
 * 반복 항목 화면에서 고치기. 내용(null이면 그대로)과 종료(null이면 계속)를 모두 보낸다.
 * 종료를 빠뜨렸다고 계속으로 바뀌면 안 되므로 둘 다 필수다
 */
export const updateRecurringRuleSchema = createUpdateSchema(recurringRules, {
  endMonth: yearMonthSchema.nullable(),
})
  .pick({ endMonth: true })
  .extend({ content: ruleContentSchema.nullable() })
  .strict()
export type UpdateRecurringRuleBody = z.infer<typeof updateRecurringRuleSchema>

/** 분배 항목 하나. 항목은 DB에서 jsonb 한 칸이라 열 정의가 없어 여기서 모양을 정한다. 새 항목은 id가 null */
const allocationGroupInputSchema = z
  .object({
    id: z.string().nullable().default(null),
    name: z.string({ error: '항목 이름을 입력하세요.' }),
    amount: z
      .number({ error: '계획 금액을 확인하세요.' })
      .int({ error: '계획 금액을 확인하세요.' }),
    categoryIds: z.array(z.string()),
  })
  .strict()

/** 분배 저장: 이번 달부터 적용할 항목 전체 */
export const saveAllocationSchema = createInsertSchema(allocations, {
  groups: z.array(allocationGroupInputSchema),
})
  .pick({ groups: true })
  .strict()
export type SaveAllocationBody = z.infer<typeof saveAllocationSchema>
