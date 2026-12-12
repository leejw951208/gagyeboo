import { jsonb, pgTable, text } from 'drizzle-orm/pg-core'
import type { AllocationLine, LegacyAllocationGroup } from '../../ledger/types.js'

/**
 * 분배. 그 달(from_month, `YYYY-MM`)부터 적용되는 한 벌이라 문서 한 칸(groups)에 둔다.
 * 지금은 다섯 줄(공용·진우·이서·고정·저축·투자, AllocationLine)을 담는다. 예전에 저장한 분배는 고정 줄 전의 네 줄이나
 * 분류를 묶던 항목(LegacyAllocationGroup)이 그대로 남아 있을 수 있어, 서버가 읽을 때 readAllocationLines로
 * 다섯 줄로 바꾼다(고정 줄은 0원). 다시 저장하면 다섯 줄 모양으로 바뀐다(칸 이름은 그대로 두어 마이그레이션이 없다)
 */
export const allocations = pgTable('allocations', {
  fromMonth: text('from_month').primaryKey(),
  groups: jsonb().$type<AllocationLine[] | LegacyAllocationGroup[]>().notNull(),
})
