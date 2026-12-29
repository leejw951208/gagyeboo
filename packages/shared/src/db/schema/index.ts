// DB 표 정의. drizzle-kit(apps/api/drizzle.config.ts)이 이 폴더를 읽어 마이그레이션을 만든다
import { allocations } from './allocations.js'
import { categories } from './categories.js'
import { people } from './people.js'
import { recurringRuleValues, recurringRules } from './recurring.js'
import { transactions } from './transactions.js'

export * from './allocations.js'
export * from './categories.js'
export * from './people.js'
export * from './recurring.js'
export * from './transactions.js'

/**
 * Drizzle 연결(apps/api)에 넘길 표 목록. 표를 더하면 여기에도 더한다.
 * 모듈을 통째로 넘기지 않는 건, 표가 아닌 값(enum 등)이 섞이지 않게 하려는 것이다
 */
export const tables = { categories, people, transactions, recurringRules, recurringRuleValues, allocations }
