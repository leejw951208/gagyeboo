import { date, integer, pgEnum, pgTable, primaryKey, text, timestamp, uuid } from 'drizzle-orm/pg-core'
import { categories, transactionType } from './categories.js'

/** 반복 주기. 매주는 두지 않는다 */
export const recurringFrequency = pgEnum('recurring_frequency', ['monthly', 'yearly'])

/**
 * 반복 항목. id는 장부 코어가 만든다.
 * 회차는 anchor_date에서 계산하고(그달에 없는 날은 말일), end_month(`YYYY-MM`)가 있으면 그 달까지만 있다
 */
export const recurringRules = pgTable('recurring_rules', {
  id: uuid().primaryKey(),
  frequency: recurringFrequency().notNull(),
  anchorDate: date('anchor_date', { mode: 'string' }).notNull(),
  endMonth: text('end_month'),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull(),
})

/**
 * 반복 항목의 '이후 모두' 이력. from 날짜의 회차부터 이 내용으로 만든다.
 * 반복 항목을 지우면 같이 지워진다
 */
export const recurringRuleValues = pgTable(
  'recurring_rule_values',
  {
    ruleId: uuid('rule_id')
      .notNull()
      .references(() => recurringRules.id, { onDelete: 'cascade' }),
    from: date({ mode: 'string' }).notNull(),
    type: transactionType().notNull(),
    amount: integer().notNull(),
    categoryId: uuid('category_id')
      .notNull()
      .references(() => categories.id),
    paymentMethod: text('payment_method'),
    memo: text(),
  },
  (t) => [primaryKey({ columns: [t.ruleId, t.from] })],
)
