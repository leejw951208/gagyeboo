import {
  isValidAmount,
  isValidIsoDate,
  type IsoDate,
  type TransactionType,
} from '@gagyeboo/shared/ledger'

// 금융 문자(카드 승인·취소, 은행 입출금) 붙여넣기 해석. 브라우저 안에서만 돈다.
// 문자 원문은 서버로 보내지 않고 저장하지도 않는다(CLAUDE.md). 해석 결과만 서버에 보낸다.
// 카드사·은행별 해석기는 두지 않고 공통 규칙으로만 찾는다(docs/superpowers/specs/2026-12-04-paste-recognition-design.md)

/** 문자 하나의 해석 결과 */
export interface ParsedMessage {
  /** 문자 원문. 해석 화면에만 보이고 서버로 보내지 않는다 */
  raw: string
  /** 찾은 금액(원). 못 찾으면 null = 인식하지 못한 문자 */
  amount: number | null
  /** 입금이 있으면 수입, 그 밖은 지출 */
  type: TransactionType
  /** 거래일. 문자에 날짜가 없으면 오늘 */
  date: IsoDate
  /** 추정한 가맹점(입금이면 보낸 사람). 틀릴 수 있다 */
  merchant: string | null
  /** 추정한 결제수단(카드사·은행 이름) */
  paymentMethod: string | null
  /** 취소 문자인지 */
  cancel: boolean
}

/** 금액 숫자: 12,000 또는 12000 */
const NUM = String.raw`\d{1,3}(?:,\d{3})+|\d+`
/** 'N원' 금액. 앞이 숫자·쉼표·점이면 더 긴 숫자의 일부라 건너뛴다 */
const WON = new RegExp(String.raw`(?<![\d,.])(${NUM})\s*원`, 'g')
/** 입금·출금 바로 뒤 숫자(원이 없어도 금액). 날짜·시각(12/03, 14:22)은 아니다 */
const BANK_AMOUNT = new RegExp(String.raw`(입금|출금)[\s:：]*(${NUM})(?![\d,]|[./:-]\d)`, 'g')
/** 바로 뒤 금액을 금액으로 보지 않는 낱말(누적·잔액 등). '이용가능한도', '포인트적립'처럼 몇 글자 붙어도 같다 */
const EXCLUDED_BEFORE = /(?:누적|잔액|한도|이용가능|포인트)[가-힣]{0,3}[\s:：]*$/
/** 가맹점 찾기에서 지울, 누적·잔액 같은 낱말과 그 뒤 금액 */
const EXCLUDED_AMOUNT = new RegExp(
  String.raw`(?:누적|잔액|한도|이용가능|포인트)[가-힣]{0,3}[\s:：]*(?:${NUM})\s*원?`,
  'g',
)

/** [Web발신] 표시(새 문자의 시작) */
const WEB_MARKER = /\[web발신\]/gi

/** 카드사·은행 이름으로 보이는 낱말: 신한카드, KB국민카드, 신한은행, 카카오뱅크 */
const ISSUER_WORD = /[A-Za-z가-힣]+(?:카드|은행|뱅크)/g
/** [ ] 안의 이름에서 뺄 낱말: [신한체크승인] → 신한 */
const BRACKET_NOISE = /승인|취소|체크|신용|결제|알림|입금|출금|사용|안내/g

/** 가맹점이 아닌 낱말(이것들로만 이루어진 낱말은 버린다): 승인, 체크승인, 승인취소, 님, 이체수수료 등 */
const NOISE_WORD =
  /^(?:승인|취소|결제|사용|체크|신용|누적|잔액|입금|출금|이체|수수료|일시불|할부|고객님|님|국내|해외|금액|정상|완료|알림|광고|안내|거래|잔여|한도)+$/

/** 가맹점으로 보기에는 너무 긴 줄(안내 문장 등) */
const MERCHANT_LINE_MAX = 30

interface DateHit {
  index: number
  length: number
  date: IsoDate | null
}

const pad2 = (n: number) => String(n).padStart(2, '0')

const toNumber = (text: string) => Number(text.replace(/,/g, ''))

/** 원문의 공백을 한 칸으로 줄인 비교용 글 */
const compact = (text: string) => text.replace(/\s+/g, ' ').trim()

/** 금액 후보(위치 순). 누적·잔액 뒤 금액, 0원, 너무 큰 금액은 뺀다 */
function amountHits(text: string): { index: number; amount: number }[] {
  const hits: { index: number; amount: number }[] = []
  for (const m of text.matchAll(WON)) {
    const before = text.slice(Math.max(0, m.index - 12), m.index)
    if (EXCLUDED_BEFORE.test(before)) continue
    hits.push({ index: m.index, amount: toNumber(m[1]) })
  }
  for (const m of text.matchAll(BANK_AMOUNT)) {
    hits.push({ index: m.index + m[0].length - m[2].length, amount: toNumber(m[2]) })
  }
  return hits.filter((h) => isValidAmount(h.amount)).sort((a, b) => a.index - b.index)
}

/** 문자에서 금액을 찾는다(맨 앞에 나온 것). 없으면 null */
export function findAmount(text: string): number | null {
  return amountHits(text)[0]?.amount ?? null
}

/**
 * 날짜 후보(위치 순). 연도가 없으면 올해로 보고, 그 날짜가 오늘보다 뒤면 작년으로 본다.
 * 달력에 없는 날이면 date가 null이다(그 자리는 가맹점 찾기에서만 지운다)
 */
function dateHits(text: string, today: IsoDate): DateHit[] {
  const thisYear = Number(today.slice(0, 4))
  const make = (y: number, m: number, d: number): IsoDate | null => {
    const iso = `${y}-${pad2(m)}-${pad2(d)}`
    return isValidIsoDate(iso) ? iso : null
  }
  const withoutYear = (m: number, d: number) => {
    const iso = make(thisYear, m, d)
    return iso !== null && iso > today ? make(thisYear - 1, m, d) : iso
  }
  const patterns: [RegExp, (m: RegExpMatchArray) => IsoDate | null][] = [
    // 2026/12/03, 2026.12.03, 2026-12-03
    [/(?<!\d)(\d{4})\s*[./-]\s*(\d{1,2})\s*[./-]\s*(\d{1,2})(?!\d)/g, (m) => make(+m[1], +m[2], +m[3])],
    // 2026년 12월 3일
    [/(?<!\d)(\d{4})년\s*(\d{1,2})월\s*(\d{1,2})일/g, (m) => make(+m[1], +m[2], +m[3])],
    // 26/12/03(두 자리 연도)
    [/(?<![\d./-])(\d{2})[./-](\d{1,2})[./-](\d{1,2})(?![\d])/g, (m) => make(2000 + +m[1], +m[2], +m[3])],
    // 12월 3일
    [/(?<![\d년])(\d{1,2})월\s*(\d{1,2})일/g, (m) => withoutYear(+m[1], +m[2])],
    // 12/03, 12.03, 12-03. 앞뒤가 숫자나 구분 기호로 이어지면(계좌·전화번호) 날짜가 아니다
    [/(?<![\d./-])(\d{1,2})[./-](\d{1,2})(?!\d|[./-]\d)/g, (m) => withoutYear(+m[1], +m[2])],
  ]
  const hits: DateHit[] = []
  for (const [pattern, toDate] of patterns) {
    for (const m of text.matchAll(pattern)) {
      // 더 긴 모양(연도 있는 날짜)이 이미 잡은 자리는 건너뛴다
      const overlaps = hits.some((h) => m.index < h.index + h.length && h.index < m.index + m[0].length)
      if (!overlaps) hits.push({ index: m.index, length: m[0].length, date: toDate(m) })
    }
  }
  return hits.sort((a, b) => a.index - b.index)
}

/** 카드사·은행 이름으로 보이는 낱말. 없으면 [ ] 안의 이름(승인·체크 등은 뺀다) */
function guessPaymentMethod(text: string): string | null {
  const issuer = text.match(ISSUER_WORD)?.[0]
  if (issuer) return issuer
  for (const m of text.matchAll(/\[([^\]\n]{1,20})\]/g)) {
    if (/발신/.test(m[1])) continue
    const name = m[1]
      .replace(/[\d*()]+/g, ' ')
      .replace(BRACKET_NOISE, ' ')
      .replace(/\s+/g, ' ')
      .trim()
    if (/[A-Za-z가-힣]/.test(name)) return name
  }
  return null
}

/** 가맹점이 아닌 낱말인지(숫자·괄호·구두점을 뺀 나머지가 없거나 승인·님 같은 낱말뿐) */
function isNoiseWord(word: string): boolean {
  const letters = word.replace(/[\d,()[\]{}<>.:;/|·~_-]/g, '')
  return letters === '' || NOISE_WORD.test(letters)
}

/** 한 조각을 가맹점 후보로 다듬는다. 낱말 단위로 잡음을 빼고 앞뒤 구두점을 걷어 낸다 */
function cleanSegment(segment: string): string | null {
  const words = segment.split(/\s+/).filter((w) => w !== '' && !isNoiseWord(w))
  let text = words.join(' ').replace(/\(\s*\)|\[\s*\]/g, '')
  text = text.replace(/^[\s,.:;/|·~_-]+|[\s,.:;/|·~_-]+$/g, '')
  // 짝이 맞지 않는 괄호만 걷어 낸다('(주)행복회사'의 괄호는 둔다)
  if (text.startsWith('(') && !text.includes(')')) text = text.slice(1)
  if (text.endsWith(')') && !text.includes('(')) text = text.slice(0, -1)
  text = text.trim()
  if (!/[A-Za-z가-힣]/.test(text)) return null
  // 안내 문장(…입니다, …하세요)은 가맹점이 아니다
  if ([...text].length > MERCHANT_LINE_MAX || text.startsWith('※') || /(?:니다|세요)$/.test(text)) {
    return null
  }
  return text
}

/** 날짜·시각 자리를 나타내는 표시(가맹점 찾기 안에서만 쓴다) */
const DATE_MARK = '\u0000'

/**
 * 가맹점 추정: 금액·날짜·시각·누적/잔액·일시불/할부·카드사 낱말·승인·가려진 이름(홍*동)·가려진 번호(1234*, **)·
 * [Web발신]을 지운 나머지에서 날짜·시각 바로 뒤 낱말, 없으면 가장 뒤에 남은 줄
 */
function guessMerchant(text: string, today: IsoDate): string | null {
  let work = text
  // 지운 자리는 줄바꿈으로 바꿔, 지운 것 양옆의 낱말이 한 가맹점으로 붙지 않게 한다
  const cut = (pattern: RegExp, mark = '\n') => {
    work = work.replace(pattern, mark)
  }
  // [ ] 표시(Web발신·카드사 이름 등)
  cut(/\[[^\]\n]*\]/g)
  // 누적·잔액 등과 그 뒤 금액, 그다음 금액
  cut(EXCLUDED_AMOUNT)
  cut(new RegExp(String.raw`(?:${NUM})\s*원`, 'g'))
  // 날짜·시각은 자리를 표시해 둔다(바로 뒤 낱말이 가맹점인 경우가 많다)
  const dates = dateHits(work, today)
  for (const hit of [...dates].reverse()) {
    work = work.slice(0, hit.index) + DATE_MARK + work.slice(hit.index + hit.length)
  }
  cut(/\d{1,2}:\d{2}(?::\d{2})?/g, DATE_MARK)
  // 가려진 이름·번호(홍*동님, 110-***-123456, 1234*)
  cut(/[가-힣A-Za-z0-9-]*\*[가-힣A-Za-z0-9*-]*/g)
  // 카드사·은행 낱말, 일시불·할부
  cut(ISSUER_WORD)
  cut(/\(?\s*(?:일시불|할부|\d+\s*개월)\s*\)?/g)
  // 글자에 붙지 않은 숫자(카드번호 조각, 입금·출금 금액)
  cut(/(?<![A-Za-z가-힣\d])[\d,]+(?![A-Za-z가-힣\d])/g)

  // 날짜·시각 표시로 나눈 첫 조각 뒤로는 모두 날짜·시각보다 뒤에 있는 글이다
  const candidates: { text: string; afterDate: boolean }[] = []
  work.split(DATE_MARK).forEach((part, i) => {
    for (const line of part.split('\n')) {
      const cleaned = cleanSegment(line)
      if (cleaned) candidates.push({ text: cleaned, afterDate: i > 0 })
    }
  })
  const afterDate = candidates.find((c) => c.afterDate)
  return (afterDate ?? candidates.at(-1))?.text ?? null
}

/** 문자 하나를 해석한다. today는 한국 시간 오늘(연도 추정·날짜가 없을 때) */
export function parseMessage(raw: string, today: IsoDate): ParsedMessage {
  const date = dateHits(raw, today).find((h) => h.date !== null)?.date ?? today
  return {
    raw,
    amount: findAmount(raw),
    type: /입금/.test(raw) ? 'income' : 'expense',
    date,
    merchant: guessMerchant(raw, today),
    paymentMethod: guessPaymentMethod(raw),
    cancel: /취소/.test(raw),
  }
}

/**
 * 붙여넣은 글을 문자 하나하나로 나눈다. [Web발신] 표시와 빈 줄로 나누고,
 * 금액이 없는 조각은 앞 조각에 붙인다(맨 앞 조각처럼 앞 조각에 금액이 없으면 다음 조각과 합친다).
 * [Web발신]으로 시작하는 조각은 늘 새 문자다(금액이 없으면 인식하지 못한 문자가 된다)
 */
export function splitMessages(text: string): string[] {
  const normalized = text.replace(/\r\n?/g, '\n')
  const messages: string[] = []
  let current: string | null = null
  for (const block of normalized.split(/(?=\[web발신\])/i)) {
    const pieces = block
      .split(/\n[ \t]*\n/)
      .map((p) => p.trim())
      .filter((p) => p !== '')
    pieces.forEach((piece, i) => {
      const startsMessage = i === 0 && /^\[web발신\]/i.test(piece)
      if (current === null) {
        current = piece
      } else if (startsMessage || (findAmount(piece) !== null && findAmount(current) !== null)) {
        messages.push(current)
        current = piece
      } else {
        current = `${current}\n${piece}`
      }
    })
  }
  if (current !== null) messages.push(current)
  return messages
}

/**
 * 붙여넣은 글 전체를 해석한다. 문자마다 하나씩, 붙여넣은 순서대로.
 * 같은 붙여넣기 안에 똑같은 문자(공백 차이는 무시)가 여러 번 있으면 하나로 합친다
 */
export function parsePaste(text: string, today: IsoDate): ParsedMessage[] {
  const seen = new Set<string>()
  const unique = splitMessages(text).filter((message) => {
    const key = compact(message.replace(WEB_MARKER, '[Web발신]'))
    if (seen.has(key)) return false
    seen.add(key)
    return true
  })
  return unique.map((message) => parseMessage(message, today))
}
