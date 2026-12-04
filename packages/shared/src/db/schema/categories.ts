import { sql } from 'drizzle-orm'
import {
  boolean,
  integer,
  pgEnum,
  pgTable,
  text,
  timestamp,
  uniqueIndex,
  uuid,
} from 'drizzle-orm/pg-core'
import type { CategoryColor } from '../../ledger/categoryStyle.js'

/** 거래 유형. 단식부기라 수입·지출 두 가지뿐이다 */
export const transactionType = pgEnum('transaction_type', ['income', 'expense'])

/**
 * 분류(1단계). 서버 하나에 장부 하나라 가계부 구분 컬럼은 없다.
 * 같은 유형 안에서 이름은 앞뒤 공백·대소문자를 무시하고 겹칠 수 없다.
 */
export const categories = pgTable(
  'categories',
  {
    id: uuid().primaryKey().defaultRandom(),
    type: transactionType().notNull(),
    name: text().notNull(),
    sortOrder: integer('sort_order').notNull(),
    /** 켜져 있으면 기록은 남지만 지출 합계에서 빠진다(저축 등). 수입 분류는 늘 false */
    excludeFromTotal: boolean('exclude_from_total').notNull().default(false),
    /** 고른 아이콘(이모지, CATEGORY_ICONS 중 하나). null이면 이름표로 정한 기본 모양(categoryStyle) */
    icon: text(),
    /** 고른 색 키(CATEGORY_COLORS 중 하나). 색값은 화면(CSS)이 정한다. null이면 기본 모양 */
    color: text().$type<CategoryColor>(),
    /** 매달 같은 월 한도(원 단위 정수, 1 이상). 지출 분류만 둔다. null이면 한도 없음 */
    monthlyLimit: integer('monthly_limit'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [uniqueIndex('categories_type_name_key').on(t.type, sql`lower(btrim(${t.name}))`)],
)
