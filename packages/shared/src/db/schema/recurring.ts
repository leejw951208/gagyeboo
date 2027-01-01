import { boolean, date, integer, jsonb, pgEnum, pgTable, primaryKey, text, timestamp, uuid } from 'drizzle-orm/pg-core'
import { DEFAULT_OWNER } from '../../ledger/owner.js'
import { categories, transactionType } from './categories.js'

/** 반복 주기. 매주는 두지 않는다 */
export const recurringFrequency = pgEnum('recurring_frequency', ['monthly', 'yearly'])

/**
 * 반복 항목. id는 장부 코어가 만든다.
 * 회차는 anchor_date에서 계산하고(그달에 없는 날은 말일), end_month(`YYYY-MM`)가 있으면 그 달까지만 있다.
 * month_end면(매월만) 회차는 매달 말일이다
 */
export const recurringRules = pgTable('recurring_rules', {
  id: uuid().primaryKey(),
  frequency: recurringFrequency().notNull(),
  anchorDate: date('anchor_date', { mode: 'string' }).notNull(),
  endMonth: text('end_month'),
  monthEnd: boolean('month_end').notNull().default(false),
  /** 고정비로 세기. 켠 반복의 공용 몫 지출만 분배의 고정 줄과 통계의 고정 지출로 센다 */
  fixedCost: boolean('fixed_cost').notNull().default(false),
  /** 휴지통 비우기로 내역을 실제로 지운 회차 날짜(`YYYY-MM-DD`). 다시 만들지 않는다 */
  skippedDates: jsonb('skipped_dates').$type<string[]>().notNull().default([]),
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
    /** 이 내용으로 만드는 회차의 몫(transactions.owner와 같은 값) */
    owner: text().notNull().default(DEFAULT_OWNER),
    /** 이 내용으로 만드는 회차의 지출 1건 합계 제외. 이미 있던 반복은 false로 채워진다 */
    excludeFromTotal: boolean('exclude_from_total').notNull().default(false),
  },
  (t) => [primaryKey({ columns: [t.ruleId, t.from] })],
)
