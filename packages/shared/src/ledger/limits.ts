// 장부 코어와 요청 검증 스키마(../categories.ts)가 함께 쓰는 길이 제한.
// zod를 끌어오지 않는 곳에 두어 화면 번들이 가볍다

/** 사람 이름의 최대 글자 수(코드 포인트 기준) */
export const PERSON_NAME_MAX = 10

/** 분류·분배 항목 이름의 최대 글자 수(코드 포인트 기준) */
export const CATEGORY_NAME_MAX = 20
