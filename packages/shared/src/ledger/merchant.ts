// 가맹점(문자 붙여넣기 인식)과 붙여넣기 초안 맞춰 보기·저장의 한도.
// 장부 코어와 요청 검증 스키마(../api.ts), 화면이 같이 쓴다. zod를 끌어오지 않는 곳에 두어 화면 번들이 가볍다

/** 가맹점 최대 글자 수. 넘으면 장부 코어가 자른다(메모·결제수단과 같은 방식) */
export const MERCHANT_MAX = 50

/** 한 번에 맞춰 보거나 저장할 수 있는 초안 수(만들기·휴지통·줄이기 각각) */
export const DRAFTS_MAX = 50

/** 취소 문자의 원래 내역을 찾는 기간(취소일 포함 그 전 31일) */
export const CANCEL_LOOKBACK_DAYS = 31

/**
 * 가맹점 비교용 키. 앞뒤 공백·여러 칸 공백·대소문자를 무시한다.
 * 가맹점이 없으면(null·빈 글자) null
 */
export function merchantKey(merchant: string | null | undefined): string | null {
  const key = (merchant ?? '').trim().replace(/\s+/g, ' ').toLowerCase()
  return key === '' ? null : key
}
