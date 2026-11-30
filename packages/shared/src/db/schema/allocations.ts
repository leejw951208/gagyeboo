import { jsonb, pgTable, text } from 'drizzle-orm/pg-core'
import type { AllocationGroup } from '../../ledger/types.js'

/**
 * 분배. 그 달(from_month, `YYYY-MM`)부터 적용되는 한 벌이라 항목 목록을 문서 한 칸(groups)에 둔다.
 * 묶은 분류 id는 외래 키가 아니다. 분류를 지우면 장부 코어가 여기서도 뺀다
 */
export const allocations = pgTable('allocations', {
  fromMonth: text('from_month').primaryKey(),
  groups: jsonb().$type<AllocationGroup[]>().notNull(),
})
