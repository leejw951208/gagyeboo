import type { Category, TransactionType } from './types'

// docs/features.md 2.5 기본 분류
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

function build(type: TransactionType, names: string[]): Category[] {
  return names.map((name, i) => ({
    id: `${type}-${i + 1}`,
    type,
    name,
    sortOrder: i,
    hidden: false,
    excludeFromTotal: type === 'expense' && EXCLUDED.has(name),
  }))
}

export function defaultCategories(): Category[] {
  return [...build('expense', EXPENSE), ...build('income', INCOME)]
}
