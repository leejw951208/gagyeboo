import { sql } from 'drizzle-orm'
import { integer, pgTable, text, timestamp, uniqueIndex } from 'drizzle-orm/pg-core'

/**
 * 누구 몫을 나눌 때 고르는 사람. 지우지 않고 hidden_month(뺀 달, `YYYY-MM`)를 적어 목록에서만 뺀다.
 * 처음부터 있던 사람의 id가 uuid가 아니라(jinwoo·iseo·me) id는 글자다. 공용은 여기 없다(내역의 owner가 'shared')
 */
export const people = pgTable(
  'people',
  {
    id: text().primaryKey(),
    name: text().notNull(),
    sortOrder: integer('sort_order').notNull(),
    hiddenMonth: text('hidden_month'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [uniqueIndex('people_name_key').on(sql`lower(btrim(${t.name}))`)],
)
