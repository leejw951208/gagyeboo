import { boolean, date, integer, pgEnum, pgTable, text, timestamp, unique, uuid } from 'drizzle-orm/pg-core'
import { DEFAULT_OWNER, OWNERS } from '../../ledger/owner.js'
import { categories, transactionType } from './categories.js'

/** 누구 몫(진우·이서·공용). 값과 이름표는 ledger/owner.ts 한곳에 둔다. 내역과 반복 항목 내용이 같이 쓴다 */
export const transactionOwner = pgEnum('transaction_owner', OWNERS)

/**
 * 거래(수입·지출 1건). id와 시각은 장부 코어가 만든다. deleted_at이 있으면 휴지통이다.
 * recurring_rule_id에는 외래 키를 걸지 않는다: 반복 항목을 목록에서 지워도
 * 이미 기록된 내역은 어느 반복에서 왔는지 그대로 기억한다(장부 코어 동작, 화면의 '반복' 표시)
 */
export const transactions = pgTable(
  'transactions',
  {
    id: uuid().primaryKey(),
    type: transactionType().notNull(),
    /** 원 단위 정수 */
    amount: integer().notNull(),
    /** 거래일. 시간 없는 날짜라 문자열('YYYY-MM-DD')로 주고받아 시간대 때문에 밀리지 않게 한다 */
    date: date({ mode: 'string' }).notNull(),
    categoryId: uuid('category_id')
      .notNull()
      .references(() => categories.id),
    paymentMethod: text('payment_method'),
    memo: text(),
    /** 가맹점(문자 붙여넣기 인식에서 찾은 것, 고칠 수 있음). 반복 항목 내용에는 두지 않는다 */
    merchant: text(),
    /** 누구 몫. 이미 있던 내역은 공용으로 채워진다 */
    owner: transactionOwner().notNull().default(DEFAULT_OWNER),
    /** 이 지출만 지출 합계에서 뺀다(분류의 합계 제외와 따로). 수입은 늘 false, 이미 있던 내역은 false로 채워진다 */
    excludeFromTotal: boolean('exclude_from_total').notNull().default(false),
    recurringRuleId: uuid('recurring_rule_id'),
    /** 몇 번째 회차인지를 그 회차의 원래 날짜로 적는다 */
    occurrenceDate: date('occurrence_date', { mode: 'string' }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull(),
    deletedAt: timestamp('deleted_at', { withTimezone: true }),
  },
  // 같은 반복 회차는 한 번만(.claude/rules/migrations.md)
  (t) => [unique('transactions_occurrence_key').on(t.recurringRuleId, t.occurrenceDate)],
)
