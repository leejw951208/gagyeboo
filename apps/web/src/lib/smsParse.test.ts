import { describe, expect, it } from 'vitest'
import { parseMessage, parsePaste, splitMessages } from './smsParse'

// 예시 문자는 모두 지어낸 것이다(실제 개인정보 없음). 카드사·은행마다 다른 모양을 공통 규칙으로 읽는지 본다

const today = '2026-12-04'

describe('문자 하나 해석', () => {
  it('신한카드 한 줄 승인: 금액·날짜·가맹점·결제수단을 찾고 누적 금액은 뺀다', () => {
    const raw = '[Web발신]\n신한카드(1234)승인 홍*동 12,000원(일시불)12/03 14:22 스타벅스 누적1,234,567원'
    expect(parseMessage(raw, today)).toEqual({
      raw,
      amount: 12_000,
      type: 'expense',
      date: '2026-12-03',
      merchant: '스타벅스',
      paymentMethod: '신한카드',
      cancel: false,
    })
  })

  it('KB국민카드 여러 줄 승인', () => {
    const raw = [
      '[Web발신]',
      'KB국민카드1234승인',
      '홍*동님',
      '45,800원 일시불',
      '12/02 19:40',
      '이마트 역삼점',
      '누적 1,234,567원',
    ].join('\n')
    expect(parseMessage(raw, today)).toMatchObject({
      amount: 45_800,
      type: 'expense',
      date: '2026-12-02',
      merchant: '이마트 역삼점',
      paymentMethod: 'KB국민카드',
      cancel: false,
    })
  })

  it('현대카드: 카드사 이름이 [ ] 안에 있고 가맹점에 숫자가 섞여 있다', () => {
    const raw = '[Web발신]\n[현대카드] 홍*동님 12/01 08:15 GS25 역삼점 3,200원 일시불 승인'
    expect(parseMessage(raw, today)).toMatchObject({
      amount: 3_200,
      date: '2026-12-01',
      merchant: 'GS25 역삼점',
      paymentMethod: '현대카드',
    })
  })

  it('삼성카드 할부: 개월 수는 가맹점에서 빼고 금액은 승인 금액', () => {
    const raw = '[Web발신]\n삼성카드 승인 홍*동 1,200,000원 03개월 11/28 13:05 하이마트 누적 2,000,000원'
    expect(parseMessage(raw, today)).toMatchObject({
      amount: 1_200_000,
      date: '2026-11-28',
      merchant: '하이마트',
      paymentMethod: '삼성카드',
    })
  })

  it('가맹점이 날짜 앞에 있으면 가장 그럴듯한 남은 낱말(뒤쪽)을 가맹점으로 본다', () => {
    const raw = '[Web발신]\n[하나카드] 홍*동님 승인 9,900원 넷플릭스 12/01 03:00'
    expect(parseMessage(raw, today)).toMatchObject({
      amount: 9_900,
      date: '2026-12-01',
      merchant: '넷플릭스',
      paymentMethod: '하나카드',
    })
  })

  it('체크카드 승인: 잔액 금액은 빼고, 체크승인 같은 낱말은 가맹점이 아니다', () => {
    const raw = '[Web발신]\nNH농협카드 홍*동님 체크승인 12,000원 12/03 12:10 김밥천국 잔액 1,000,000원'
    expect(parseMessage(raw, today)).toMatchObject({
      amount: 12_000,
      merchant: '김밥천국',
      paymentMethod: 'NH농협카드',
      type: 'expense',
    })
  })

  it('[○○체크승인]처럼 [ ] 안의 이름은 승인·체크 같은 낱말을 빼고 결제수단으로 본다', () => {
    const raw = '[신한체크승인] 홍*동 4,500원 12/03 10:00 투썸플레이스'
    expect(parseMessage(raw, today)).toMatchObject({
      amount: 4_500,
      merchant: '투썸플레이스',
      paymentMethod: '신한',
    })
  })

  it('은행 입금: 원이 없어도 입금 뒤 숫자를 금액으로 보고 수입이다. 잔액은 뺀다', () => {
    const raw = '[Web발신]\n[신한은행] 12/03 09:00\n입금 3,000,000\n잔액 5,234,567\n(주)행복회사'
    expect(parseMessage(raw, today)).toEqual({
      raw,
      amount: 3_000_000,
      type: 'income',
      date: '2026-12-03',
      merchant: '(주)행복회사',
      paymentMethod: '신한은행',
      cancel: false,
    })
  })

  it('은행 출금: 출금 뒤 숫자가 금액이고 지출이다. 가려진 계좌번호는 가맹점이 아니다', () => {
    const raw = '[Web발신]\n[KB] 12/02 09:00 123456**789 출금 55,000 SKT통신요금 잔액 1,200,000'
    expect(parseMessage(raw, today)).toMatchObject({
      amount: 55_000,
      type: 'expense',
      date: '2026-12-02',
      merchant: 'SKT통신요금',
      paymentMethod: 'KB',
    })
  })

  it('입금 금액에 원이 붙어 있어도 되고, 은행 이름을 못 찾으면 결제수단은 비운다', () => {
    const raw = '우리 12/03 14:22\n1002-***-123456\n입금 50,000원\n홍길동'
    expect(parseMessage(raw, today)).toMatchObject({
      amount: 50_000,
      type: 'income',
      merchant: '홍길동',
      paymentMethod: null,
    })
  })

  it('입금 뒤 숫자와 다른 원 금액이 함께 있으면 앞에 나온 것이 금액이다', () => {
    const raw = '[KB] 12/03 10:00 입금 120,000 이체수수료 500원 김철수'
    expect(parseMessage(raw, today)).toMatchObject({ amount: 120_000, type: 'income', merchant: '김철수' })
  })

  it('취소 문자: 취소가 들어 있으면 취소이고, 취소 낱말은 가맹점에서 뺀다', () => {
    const full = '[Web발신]\n신한카드(1234)취소 홍*동 12,000원 12/03 15:00 스타벅스'
    expect(parseMessage(full, today)).toMatchObject({
      amount: 12_000,
      type: 'expense',
      merchant: '스타벅스',
      cancel: true,
    })
    const partial = '[Web발신]\n[현대카드] 홍*동님 승인취소 4,000원 12/03 16:00 스타벅스'
    expect(parseMessage(partial, today)).toMatchObject({ amount: 4_000, merchant: '스타벅스', cancel: true })
  })

  it('한도·이용가능·포인트 바로 뒤 금액도 뺀다', () => {
    const raw = '롯데카드 승인 25,000원 12/02 19:40 교촌치킨 이용가능한도 1,000,000원 포인트 250원'
    expect(parseMessage(raw, today)).toMatchObject({ amount: 25_000, merchant: '교촌치킨' })
    expect(parseMessage('잔여한도 500,000원 포인트적립 100원', today).amount).toBeNull()
  })

  it('금액은 쉼표 없이 써도 되고, 0원이나 너무 큰 금액은 금액으로 보지 않는다', () => {
    expect(parseMessage('BC카드 승인 8900원 12/03 다이소', today)).toMatchObject({
      amount: 8_900,
      merchant: '다이소',
      paymentMethod: 'BC카드',
    })
    expect(parseMessage('승인 0원 12/03 다이소', today).amount).toBeNull()
    expect(parseMessage('승인 99,999,999,999원 12/03', today).amount).toBeNull()
  })

  describe('날짜', () => {
    it('여러 모양을 읽고 시각은 버린다', () => {
      const dateOf = (text: string) => parseMessage(`카드 승인 1,000원 ${text} 가게`, today).date
      expect(dateOf('12/03 14:22')).toBe('2026-12-03')
      expect(dateOf('12.03')).toBe('2026-12-03')
      expect(dateOf('12-03')).toBe('2026-12-03')
      expect(dateOf('12월 3일')).toBe('2026-12-03')
      expect(dateOf('2026/12/03 14:22')).toBe('2026-12-03')
      expect(dateOf('2025.11.30')).toBe('2025-11-30')
      expect(dateOf('2026년 1월 5일')).toBe('2026-01-05')
      expect(dateOf('25/11/30')).toBe('2025-11-30')
    })

    it('연도가 없으면 올해, 그 날짜가 오늘보다 뒤면 작년으로 본다', () => {
      const newYear = '2026-01-02'
      const dateOf = (text: string) => parseMessage(`승인 1,000원 ${text} 가게`, newYear).date
      expect(dateOf('12/31')).toBe('2025-12-31')
      expect(dateOf('01/02')).toBe('2026-01-02')
      expect(dateOf('1월 1일')).toBe('2026-01-01')
      // 연도가 있으면 그대로(오늘보다 뒤여도)
      expect(dateOf('2026/03/01')).toBe('2026-03-01')
    })

    it('날짜가 없거나 달력에 없는 날이면 오늘', () => {
      expect(parseMessage('승인 1,000원 가게', today).date).toBe(today)
      expect(parseMessage('승인 1,000원 13/45 가게', today).date).toBe(today)
      expect(parseMessage('승인 1,000원 02/30 가게', today).date).toBe(today)
    })

    it('전화번호·계좌번호 조각은 날짜로 보지 않는다', () => {
      expect(parseMessage('승인 1,000원 문의 1588-1688 가게', today).date).toBe(today)
      expect(parseMessage('입금 1,000 계좌 110-12-345678', today).date).toBe(today)
    })
  })

  it('금액을 못 찾으면 인식하지 못한 문자(amount null). 찾은 날짜·결제수단은 남긴다', () => {
    const notice = '[Web발신]\n[신한카드] 11/25 결제일 안내입니다. 자세한 내용은 앱에서 확인하세요.'
    expect(parseMessage(notice, today)).toMatchObject({
      raw: notice,
      amount: null,
      date: '2026-11-25',
      paymentMethod: '신한카드',
    })
    expect(parseMessage('해외승인 USD 12.50 AMAZON', today)).toMatchObject({ amount: null, date: today })
  })
})

describe('여러 건 나누기', () => {
  const a = '[Web발신]\n신한카드(1234)승인 홍*동 12,000원(일시불)12/03 14:22 스타벅스'
  const b = '[Web발신]\n[현대카드] 홍*동님 12/01 08:15 GS25 역삼점 3,200원 일시불 승인'

  it('[Web발신] 표시마다 나눈다(빈 줄이 없어도)', () => {
    expect(splitMessages(`${a}\n${b}`)).toEqual([a, b])
    expect(splitMessages(`${a}${b}`)).toEqual([a, b])
  })

  it('빈 줄로 나눈다. 줄바꿈 모양(\\r\\n)은 가리지 않는다', () => {
    const plainA = '신한카드 승인 12,000원 12/03 스타벅스'
    const plainB = '삼성카드 승인 4,500원 12/02 이디야'
    expect(splitMessages(`${plainA}\r\n\r\n${plainB}\r\n`)).toEqual([plainA, plainB])
    expect(splitMessages(`\n\n${plainA}\n   \n${plainB}\n\n`)).toEqual([plainA, plainB])
  })

  it('금액이 없는 조각은 앞 조각에 붙이고, 맨 앞 조각이면 다음 조각과 합친다', () => {
    const body = '신한카드 승인 12,000원 12/03 스타벅스'
    expect(splitMessages(`${body}\n\n누적 1,234,567원`)).toEqual([`${body}\n누적 1,234,567원`])
    expect(splitMessages(`[Web발신]\n\n${body}`)).toEqual([`[Web발신]\n${body}`])
    expect(splitMessages(`[Web발신]\n신한카드 승인 홍*동\n\n12,000원 12/03 스타벅스`)).toEqual([
      '[Web발신]\n신한카드 승인 홍*동\n12,000원 12/03 스타벅스',
    ])
  })

  it('[Web발신]으로 시작하는 새 문자는 금액이 없어도 따로 둔다(인식하지 못한 문자로 보인다)', () => {
    const notice = '[Web발신]\n택배가 도착했습니다.'
    expect(splitMessages(`${a}\n\n${notice}`)).toEqual([a, notice])
  })

  it('비었거나 공백뿐이면 없다', () => {
    expect(splitMessages('')).toEqual([])
    expect(splitMessages(' \n\n \n')).toEqual([])
  })
})

describe('붙여넣기 전체 해석(parsePaste)', () => {
  const a = '[Web발신]\n신한카드(1234)승인 홍*동 12,000원(일시불)12/03 14:22 스타벅스'
  const cancel = '[Web발신]\n신한카드(1234)취소 홍*동 12,000원 12/03 15:00 스타벅스'
  const notice = '[Web발신]\n택배가 도착했습니다.'

  it('문자마다 해석해 순서대로 준다(인식하지 못한 문자 포함)', () => {
    const result = parsePaste(`${a}\n${cancel}\n${notice}`, today)
    expect(result.map((m) => [m.amount, m.cancel, m.merchant])).toEqual([
      [12_000, false, '스타벅스'],
      [12_000, true, '스타벅스'],
      [null, false, null],
    ])
    expect(result[2].raw).toBe(notice)
  })

  it('같은 붙여넣기 안에 똑같은 문자가 두 번이면 하나로 합친다(공백 차이는 무시)', () => {
    const spaced = a.replace(' 12,000원', '  12,000원').replace('\n', '\n ')
    const result = parsePaste(`${a}\n\n${cancel}\n\n${spaced}\n${a}`, today)
    expect(result.map((m) => m.raw)).toEqual([a, cancel])
  })
})
