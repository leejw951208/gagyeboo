import type { Transaction } from './types.js'

// 모든 달 내역 검색(장부 코어 searchEntries). 검색어 문구는 요청 검증 스키마(../api.ts)도 같이 쓴다.
// zod를 끌어오지 않는 곳에 두어 화면 번들이 가볍다

/** 검색어 최대 글자 수(앞뒤 공백을 뺀 뒤, 코드 포인트 기준) */
export const SEARCH_QUERY_MAX = 50
/** 검색 결과로 돌려주는 최대 건수. 맞는 내역 전체 수는 따로 준다 */
export const SEARCH_LIMIT = 200

/** 검색어가 비었거나(공백만 포함) 문자열이 아닐 때 */
export const SEARCH_QUERY_ERROR = '검색어를 입력하세요.'
/** 검색어가 너무 길 때 */
export const SEARCH_QUERY_TOO_LONG = `검색어는 ${SEARCH_QUERY_MAX}자까지 쓸 수 있어요.`

/** 다듬은 검색어(앞뒤 공백을 뺀 것)가 규칙에 맞지 않으면 그 문구, 맞으면 null */
export function searchQueryError(query: string): string | null {
  if (query === '') return SEARCH_QUERY_ERROR
  if ([...query].length > SEARCH_QUERY_MAX) return SEARCH_QUERY_TOO_LONG
  return null
}

/** 숫자와 쉼표로만 된 검색어(숫자가 하나는 있어야 한다)면 그 금액, 아니면 null */
function amountOf(query: string): number | null {
  if (!/^[\d,]+$/.test(query) || !/\d/.test(query)) return null
  return Number(query.replace(/,/g, ''))
}

/**
 * 내역이 검색어에 맞는지 보는 함수를 만든다. query는 다듬은 검색어다.
 * 가맹점·메모·결제수단·분류 이름에 검색어가 들어 있으면 맞다(대소문자 무시).
 * 검색어가 숫자(쉼표 허용)면 금액이 같은 내역도 맞다(12,000 → 12000원)
 */
export function searchMatcher(
  query: string,
  categoryName: (categoryId: string) => string | undefined,
): (
  tx: Pick<Transaction, 'amount' | 'merchant' | 'memo' | 'paymentMethod' | 'categoryId'>,
) => boolean {
  const needle = query.toLowerCase()
  const amount = amountOf(query)
  const has = (text: string | null | undefined) =>
    text != null && text.toLowerCase().includes(needle)
  return (tx) =>
    tx.amount === amount ||
    has(tx.merchant) ||
    has(tx.memo) ||
    has(tx.paymentMethod) ||
    has(categoryName(tx.categoryId))
}
