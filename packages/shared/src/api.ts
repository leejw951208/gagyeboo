import { createInsertSchema, createSelectSchema, createUpdateSchema } from 'drizzle-zod'
import { z } from 'zod'
import { categoryColorSchema, transactionTypeSchema } from './categories.js'
import { allocations } from './db/schema/allocations.js'
import { categories } from './db/schema/categories.js'
import { recurringFrequency, recurringRuleValues, recurringRules } from './db/schema/recurring.js'
import { transactions } from './db/schema/transactions.js'
import { excludedCategoryIds, readAllocationLines } from './ledger/allocation.js'
import { isValidIsoDate, isValidYearMonth } from './ledger/date.js'
import { EXCLUDE_ERROR } from './ledger/ledger.js'
import { TRANSACTION_ID_ERROR } from './ledger/core.js'
import { DRAFTS_MAX } from './ledger/merchant.js'
import {
  ALLOCATION_LINE_ERROR,
  DEFAULT_OWNER,
  OWNER_ERROR,
} from './ledger/owner.js'
import { SEARCH_QUERY_ERROR } from './ledger/search.js'

// 장부 API 요청 검증. 모양(타입·필수 여부·정수 여부)만 본다.
// 금액 범위, 분류가 있는지, 날짜가 달력에 있는지 같은 의미 검증은 장부 코어가 해서 화면과 같은 문구가 나온다.
// 모양이 틀렸을 때도 화면에 그대로 보여 줄 수 있게, 장부 코어가 같은 칸에 쓰는 문구를 쓴다

const DATE_ERROR = '날짜를 확인하세요.'
const AMOUNT_ERROR = '금액을 1원 이상 정수로 입력하세요.'
const MERCHANT_ERROR = '가맹점을 확인하세요.'

/** 경로의 날짜(YYYY-MM-DD). 달력에 있는 날만 */
export const isoDateSchema = z
  .string({ error: DATE_ERROR })
  .refine(isValidIsoDate, { error: DATE_ERROR })

/** 경로·쿼리·본문의 달(YYYY-MM). 1~12월만 */
export const yearMonthSchema = z
  .string({ error: DATE_ERROR })
  .refine(isValidYearMonth, { error: DATE_ERROR })

/**
 * 검색어(쿼리 q). 문자열 하나인지만 본다(빠졌거나 q가 여러 개면 문자열이 아니다).
 * 앞뒤 공백을 뺀 1~50자인지는 장부 코어(searchEntries)가 본다
 */
export const searchQuerySchema = z.string({ error: SEARCH_QUERY_ERROR })

/** 누구 몫('shared' 또는 사람 id). 있는 사람인지는 장부 코어가 본다. 문구는 장부 코어와 같다 */
export const ownerSchema = z.string({ error: OWNER_ERROR }).min(1, { error: OWNER_ERROR })

/** 거래 표에서 만든 입력 칸들. 아래 거래 입력·새 내역 만들기가 필요한 칸만 고른다 */
const transactionColumnsSchema = createInsertSchema(transactions, {
  // 새 내역 만들기에서 화면이 정해 보내는 id(선택). 같은 id로 다시 보내도 하나만 생긴다(장부 코어)
  id: z.uuid({ error: TRANSACTION_ID_ERROR }).optional(),
  type: transactionTypeSchema,
  amount: z.number({ error: AMOUNT_ERROR }).int({ error: AMOUNT_ERROR }),
  date: z.string({ error: DATE_ERROR }),
  // DB 열은 uuid지만, 없는 분류와 같은 문구가 나오게 모양은 문자열만 본다
  categoryId: z.string({ error: '카테고리를 고르세요.' }),
  paymentMethod: z.string().nullable().default(null),
  memo: z.string().nullable().default(null),
  merchant: z.string({ error: MERCHANT_ERROR }).nullable().optional(),
  // 몫은 빠지면 빠진 채로 둔다: 장부 코어가 새 내역은 공용으로, 고치기는 그대로 두는 것으로 읽는다
  owner: ownerSchema.optional(),
  // 지출 1건 합계 제외도 빠지면 빠진 채로 둔다: 새 내역은 false, 고치기는 그대로(수입은 장부 코어가 false로 맞춘다)
  excludeFromTotal: z.boolean({ error: EXCLUDE_ERROR }).optional(),
})

const inputColumns = {
  type: true,
  amount: true,
  date: true,
  categoryId: true,
  paymentMethod: true,
  memo: true,
  merchant: true,
  owner: true,
  excludeFromTotal: true,
} as const

/**
 * 거래 입력: 추가·고치기·반복 '이 내역만'. 결제수단·메모는 빠지면 null.
 * 가맹점은 빠지면 빠진 채로 둔다: 장부 코어가 새 내역은 null로, 고치기는 그대로 두는 것으로 읽는다(null이면 지움).
 * 몫·지출 1건 합계 제외도 빠지면 빠진 채로 둔다(새 내역은 공용·합계에 넣음, 고치기는 그대로).
 * id는 받지 않는다(고치기는 경로의 id로 정한다)
 */
export const transactionInputSchema = transactionColumnsSchema.pick(inputColumns).strict()
export type TransactionInputBody = z.infer<typeof transactionInputSchema>

/**
 * 새 내역 만들기(POST /api/transactions): 거래 입력 + 화면이 정한 id(선택, uuid).
 * 그 id의 내역이 이미 있으면 서버는 아무것도 바꾸지 않고 그 내역을 준다. 모양이 틀리면 '내역 id를 확인하세요.'
 */
export const newTransactionSchema = transactionColumnsSchema
  .pick({ ...inputColumns, id: true })
  .strict()
export type NewTransactionBody = z.infer<typeof newTransactionSchema>

/** 여러 건 지우기·되살리기에서 한 번에 보낼 수 있는 내역 수 */
const TRANSACTION_IDS_MAX = 500
const PICK_ERROR = '내역을 고르세요.'

/**
 * 여러 건 지우기·되살리기 본문 { ids }. id 목록은 DB 열이 아니라 여기서 모양을 정한다.
 * 내역 id는 경로의 id처럼 문자열만 본다(없는 id는 장부 코어가 '없는 내역입니다.'로 막는다).
 * 1~500개, 같은 id는 한 번으로 줄인다
 */
export const transactionIdsSchema = z
  .object(
    {
      ids: z
        .array(z.string({ error: PICK_ERROR }), { error: PICK_ERROR })
        .min(1, { error: PICK_ERROR })
        .max(TRANSACTION_IDS_MAX, { error: `한 번에 ${TRANSACTION_IDS_MAX}건까지 할 수 있어요.` })
        .transform((ids) => [...new Set(ids)]),
    },
    { error: PICK_ERROR },
  )
  .strict()
export type TransactionIdsBody = z.infer<typeof transactionIdsSchema>

const TOO_MANY_DRAFTS = `한 번에 ${DRAFTS_MAX}건까지 할 수 있어요.`
const LOOKUP_ERROR = '맞춰 볼 내역이 없어요.'
const APPLY_ERROR = '저장할 내역을 고르세요.'

/**
 * 붙여넣기 초안 하나의 해석 결과(유형·금액·날짜·가맹점·취소 여부). 문자 원문은 받지 않는다(모르는 칸은 막는다).
 * 가맹점은 빠지면 null, 취소 여부는 빠지면 false. 금액 범위·날짜가 달력에 있는지는 장부 코어가 본다
 */
const draftQuerySchema = transactionInputSchema
  .pick({ type: true, amount: true, date: true })
  .extend({
    merchant: z.string({ error: MERCHANT_ERROR }).nullable().default(null),
    cancel: z.boolean({ error: '취소 여부를 확인하세요.' }).default(false),
  })
  .strict()

/** 붙여넣기 초안 맞춰 보기 본문 { items }(1~50건) */
export const lookupDraftsSchema = z
  .object(
    {
      items: z
        .array(draftQuerySchema, { error: LOOKUP_ERROR })
        .min(1, { error: LOOKUP_ERROR })
        .max(DRAFTS_MAX, { error: TOO_MANY_DRAFTS }),
    },
    { error: LOOKUP_ERROR },
  )
  .strict()
export type LookupDraftsBody = z.infer<typeof lookupDraftsSchema>

/** 원래 내역 금액 줄이기(부분 취소). newAmount는 줄인 뒤 금액이고, 범위는 장부 코어가 본다 */
const reduceDraftSchema = z
  .object({
    id: z.string({ error: PICK_ERROR }),
    newAmount: z.number({ error: AMOUNT_ERROR }).int({ error: AMOUNT_ERROR }),
  })
  .strict()

/**
 * 붙여넣기 초안 한 번에 저장 본문 { create, trash, reduce }. 목록마다 0~50건이고 빠지면 빈 목록,
 * 모두 비면 막는다. 만들기는 거래 입력과 같고, 같은 휴지통 id는 한 번으로 줄인다
 */
export const applyDraftsSchema = z
  .object(
    {
      create: z
        .array(transactionInputSchema, { error: APPLY_ERROR })
        .max(DRAFTS_MAX, { error: TOO_MANY_DRAFTS })
        .default([]),
      trash: z
        .array(z.string({ error: PICK_ERROR }), { error: APPLY_ERROR })
        .max(DRAFTS_MAX, { error: TOO_MANY_DRAFTS })
        .transform((ids) => [...new Set(ids)])
        .default([]),
      reduce: z
        .array(reduceDraftSchema, { error: APPLY_ERROR })
        .max(DRAFTS_MAX, { error: TOO_MANY_DRAFTS })
        .default([]),
    },
    { error: APPLY_ERROR },
  )
  .strict()
  .refine((body) => body.create.length + body.trash.length + body.reduce.length > 0, {
    error: APPLY_ERROR,
  })
export type ApplyDraftsBody = z.infer<typeof applyDraftsSchema>

/**
 * 반복 회차의 내용(날짜 제외): '이후 모두', 반복 고치기. 가맹점은 반복 항목 내용에 두지 않는다.
 * 몫·지출 1건 합계 제외는 담는다(빠지면 장부 코어가 그 회차의 값을 그대로 둔다)
 */
export const ruleContentSchema = transactionInputSchema.omit({ date: true, merchant: true })

const FIXED_COST_ERROR = '고정비로 셀지 확인하세요.'

/** 반복 항목 만들기. 첫 회차 날짜는 transaction.date. 종료는 빠지면 계속(null), 말일·고정비 여부는 빠지면 false */
export const newRecurringRuleSchema = createInsertSchema(recurringRules, {
  frequency: z.enum(recurringFrequency.enumValues, { error: '기록 주기를 고르세요.' }),
  endMonth: yearMonthSchema.nullable().default(null),
  monthEnd: z.boolean({ error: '매월 말일 여부를 확인하세요.' }).default(false),
  fixedCost: z.boolean({ error: FIXED_COST_ERROR }).default(false),
})
  .pick({ frequency: true, endMonth: true, monthEnd: true, fixedCost: true })
  .extend({ transaction: transactionInputSchema })
  .strict()
export type NewRecurringRuleBody = z.infer<typeof newRecurringRuleSchema>

/**
 * 반복 항목 화면에서 고치기. 내용(null이면 그대로)과 종료(null이면 계속)를 모두 보낸다.
 * 종료를 빠뜨렸다고 계속으로 바뀌면 안 되므로 둘 다 필수다. 고정비 여부는 빠지면 그대로 둔다
 */
export const updateRecurringRuleSchema = createUpdateSchema(recurringRules, {
  endMonth: yearMonthSchema.nullable(),
  fixedCost: z.boolean({ error: FIXED_COST_ERROR }).optional(),
})
  .pick({ endMonth: true, fixedCost: true })
  .extend({ content: ruleContentSchema.nullable() })
  .strict()
export type UpdateRecurringRuleBody = z.infer<typeof updateRecurringRuleSchema>

/**
 * 분배 한 줄(공용·사람·고정·저축·투자). 줄은 DB에서 jsonb 한 칸(allocations.groups)에 담겨 열 정의가 없어
 * 여기서 모양을 정한다. 하루 금액 보기(daily)는 빠지면 값 없이 받는다(장부 코어가 몫 줄은 꺼짐으로 맞춘다).
 * 그 달의 줄이 줄마다 한 번인지, 금액 범위는 장부 코어가 본다. 옛 기록 가져오기도 같은 모양이다
 */
const allocationLineSchema = z
  .object({
    line: z.string({ error: ALLOCATION_LINE_ERROR }),
    amount: z
      .number({ error: '예산 금액을 확인하세요.' })
      .int({ error: '예산 금액을 확인하세요.' }),
    daily: z.boolean({ error: '하루 금액 보기 여부를 확인하세요.' }).optional(),
  })
  .strict()

/** 분배 저장: 그 달부터 적용할 줄 */
export const saveAllocationSchema = z.object({ lines: z.array(allocationLineSchema) }).strict()
export type SaveAllocationBody = z.infer<typeof saveAllocationSchema>

// 옛 기록 가져오기(POST /api/import): 브라우저 저장소에 있던 장부(LedgerState) 전체.
// 여기서는 모양만 보고 지금 모양으로 맞춘다. 금액·날짜·참조 같은 규칙은 장부 코어(importState)가 본다.
// 브라우저의 id는 uuid가 아닐 수 있어('expense-1') id 칸은 문자열만 보고, 시각은 ISO 문자열로 받는다.
// 모르는 칸은 버린다(예전 분류의 hidden 등)

const IMPORT_SHAPE_ERROR = '옮길 기록을 읽을 수 없어요.'

const importCategorySchema = createSelectSchema(categories, {
  id: z.string(),
  type: transactionTypeSchema,
  // 아이콘·색이 생기기 전 데이터에는 두 칸이 없다(= 기본 모양). 이름에 없는 표시 글자는 장부 코어가 비운다
  icon: z
    .string()
    .nullish()
    .transform((v) => v ?? null),
  color: categoryColorSchema.nullish().transform((v) => v ?? null),
  // 한도가 생기기 전 데이터에는 칸이 없다(= 한도 없음). 1원 이상인지·지출 분류인지는 장부 코어가 본다
  monthlyLimit: z
    .number()
    .int()
    .nullish()
    .transform((v) => v ?? null),
}).omit({ createdAt: true })

const importTransactionSchema = createSelectSchema(transactions, {
  id: z.string(),
  type: transactionTypeSchema,
  categoryId: z.string(),
  // 반복 기능 이전 데이터에는 두 칸이 없다
  recurringRuleId: z
    .string()
    .nullish()
    .transform((v) => v ?? null),
  occurrenceDate: z
    .string()
    .nullish()
    .transform((v) => v ?? null),
  // 가맹점이 생기기 전 데이터에는 칸이 없다(= 가맹점 없음)
  merchant: z
    .string()
    .nullish()
    .transform((v) => v ?? null),
  // 몫이 생기기 전 데이터에는 칸이 없다(= 공용)
  owner: ownerSchema.nullish().transform((v) => v ?? DEFAULT_OWNER),
  // 지출 1건 합계 제외가 생기기 전 데이터에는 칸이 없다(= 합계에 넣음)
  excludeFromTotal: z
    .boolean()
    .nullish()
    .transform((v) => v ?? false),
  createdAt: z.string(),
  updatedAt: z.string(),
  deletedAt: z.string().nullable(),
})

const importRuleSchema = createSelectSchema(recurringRules, {
  id: z.string(),
  createdAt: z.string(),
  updatedAt: z.string(),
  // 말일 반복이 생기기 전의 브라우저 저장소에는 칸이 없다(= 말일 반복 아님)
  monthEnd: z.boolean().default(false),
  // 고정비 표시가 생기기 전 데이터에는 칸이 없다(= 표시 안 함)
  fixedCost: z.boolean().default(false),
  // 휴지통 비우기는 브라우저 저장소 시절에 없었다
  skippedDates: z.array(z.string()).default([]),
}).extend({
  values: z.array(
    createSelectSchema(recurringRuleValues, {
      type: transactionTypeSchema,
      categoryId: z.string(),
      // 몫이 생기기 전 데이터에는 칸이 없다(= 공용)
      owner: ownerSchema.nullish().transform((v) => v ?? DEFAULT_OWNER),
      // 지출 1건 합계 제외가 생기기 전 데이터에는 칸이 없다(= 합계에 넣음)
      excludeFromTotal: z
        .boolean()
        .nullish()
        .transform((v) => v ?? false),
    }).omit({ ruleId: true }),
  ),
})

/** 예전 분배 항목(분류를 묶던 모양, LegacyAllocationGroup). 옛 장부에는 이 모양만 있다 */
const legacyAllocationGroupSchema = z.object({
  id: z.string(),
  name: z.string(),
  amount: z.number().int(),
  categoryIds: z.array(z.string()),
  daily: z.boolean().optional(),
  owner: z.string().optional(),
})

/**
 * 분배 한 벌: 줄 모양(다섯 줄, 또는 고정 줄 전의 네 줄) 또는 예전 모양(항목 목록).
 * 고정 줄 전의 네 줄과 예전 모양은 아래 ledgerStateSchema가 다섯 줄로 바꾼다
 */
const importAllocationSchema = z.union([
  z.object({ from: z.string(), lines: z.array(allocationLineSchema) }),
  createSelectSchema(allocations, { groups: z.array(legacyAllocationGroupSchema) })
    .omit({ fromMonth: true })
    .extend({ from: z.string() }),
])

const ledgerStateSchema = z.object({
  version: z.literal(1),
  categories: z.array(importCategorySchema),
  transactions: z.array(importTransactionSchema),
  // 반복·분배 기능 이전 데이터에는 칸이 없다(화면 저장소도 빈 목록으로 읽었다)
  recurringRules: z
    .array(importRuleSchema)
    .nullish()
    .transform((v) => v ?? []),
  allocations: z
    .array(importAllocationSchema)
    .nullish()
    .transform((v) => v ?? []),
}).transform((state) => {
  // 예전 모양의 분배는 이 장부의 합계 제외 분류로 다섯 줄로 바꾼다(저장된 분배·옛 브라우저 장부와 같은 readAllocationLines).
  // 고정 줄 전의 네 줄은 고정 줄을 0원으로 채운다. 고정 줄이 있는 줄 모양은 그대로 두어 장부 코어가 검증한다
  const excludedIds = excludedCategoryIds(state.categories)
  return {
    ...state,
    // 옛 장부에는 사람 목록이 없다. 장부 코어가 서버의 목록에 맞춘다
    people: [],
    allocations: state.allocations.map((a) => {
      if (!('lines' in a)) return { from: a.from, lines: readAllocationLines(a.groups, excludedIds) }
      if (a.lines.some((l) => l.line === 'fixed')) return a
      return { from: a.from, lines: readAllocationLines(a.lines, excludedIds) }
    }),
  }
})

/** 옛 기록 가져오기 본문. 모양이 어디서 틀렸든 화면에는 한 문구로 알린다 */
export const importLedgerSchema = z.unknown().transform((value, ctx) => {
  const parsed = ledgerStateSchema.safeParse(value)
  if (parsed.success) return parsed.data
  ctx.addIssue({ code: 'custom', message: IMPORT_SHAPE_ERROR })
  return z.NEVER
})
export type ImportLedgerBody = z.infer<typeof importLedgerSchema>
