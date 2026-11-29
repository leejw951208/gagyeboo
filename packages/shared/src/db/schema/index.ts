// DB 표 정의. drizzle-kit(apps/api/drizzle.config.ts)이 이 폴더를 읽어 마이그레이션을 만든다
import { categories } from './categories.js'

export * from './categories.js'

/**
 * Drizzle 연결에 넘길 표 목록. 표를 더하면 여기에도 더한다.
 * (모듈을 통째로 넘기면 CommonJS 변환이 끼워 넣는 `default` 같은 값 때문에 Drizzle이 깨진다)
 */
export const tables = { categories }
