// 금액은 원 단위 정수로만 다룬다. 천 단위 구분 기호는 표시할 때만 붙인다.

/** DB `integer` 컬럼 상한에 맞춘 최대 금액 (약 21억 원) */
export const MAX_AMOUNT = 2_147_483_647

const NUMBER = new Intl.NumberFormat('ko-KR')

/** 12000 → '12,000' */
export function formatNumber(amount: number): string {
  return NUMBER.format(amount)
}

/** 12000 → '12,000원' */
export function formatWon(amount: number): string {
  return `${NUMBER.format(amount)}원`
}

export function isValidAmount(amount: number): boolean {
  return Number.isSafeInteger(amount) && amount > 0 && amount <= MAX_AMOUNT
}

/**
 * 입력창 문자열에서 숫자만 골라 금액으로 바꾼다.
 * 숫자가 없으면 null, 최대 금액을 넘으면 undefined(입력 거부)를 돌려준다.
 */
export function parseAmountInput(raw: string): number | null | undefined {
  const digits = raw.replace(/\D/g, '').replace(/^0+(?=\d)/, '')
  if (digits === '') return null
  if (digits.length > String(MAX_AMOUNT).length) return undefined
  const amount = Number(digits)
  return amount > MAX_AMOUNT ? undefined : amount
}

/** 빠른 금액 버튼: 더한 값이 최대 금액을 넘지 않게 한다 */
export function addAmount(current: number | null, delta: number): number {
  return Math.min((current ?? 0) + delta, MAX_AMOUNT)
}
