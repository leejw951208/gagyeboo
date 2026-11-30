// 한국어 조사 고르기

const HANGUL_START = 0xac00
const HANGUL_END = 0xd7a3
/** 종성(받침) ㄹ의 번호 */
const RIEUL = 8

/** 마지막 글자의 받침에 맞춰 '로'/'으로'를 붙인다. 받침이 없거나 ㄹ이면 '로' */
export function withRo(word: string): string {
  const code = word.charCodeAt(word.length - 1)
  if (code < HANGUL_START || code > HANGUL_END) return `${word}로`
  const final = (code - HANGUL_START) % 28
  return `${word}${final === 0 || final === RIEUL ? '로' : '으로'}`
}
