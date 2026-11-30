// 처음 쓰는 장부에 채우는 기본 분류(docs/features.md 2.5).
// 화면의 apps/web/src/data/defaultCategories.ts와 같은 목록·순서다.

export interface DefaultCategory {
  type: 'income' | 'expense'
  name: string
  sortOrder: number
  excludeFromTotal: boolean
}

const EXPENSE = [
  '식비',
  '외식',
  '생활',
  '교통',
  '주거·관리비',
  '통신',
  '의료',
  '쇼핑',
  '문화·여가',
  '교육',
  '경조사',
  '저축',
  '기타',
]
const INCOME = ['급여', '부수입', '용돈', '기타']

/** 지출 합계에서 빼는 기본 분류 */
const EXCLUDED = new Set(['저축'])

const build = (type: DefaultCategory['type'], names: string[]): DefaultCategory[] =>
  names.map((name, i) => ({
    type,
    name,
    sortOrder: i,
    excludeFromTotal: type === 'expense' && EXCLUDED.has(name),
  }))

export const DEFAULT_CATEGORIES: readonly DefaultCategory[] = [
  ...build('expense', EXPENSE),
  ...build('income', INCOME),
]
