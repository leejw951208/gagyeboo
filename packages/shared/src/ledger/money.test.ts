import { describe, expect, it } from 'vitest'
import {
  MAX_AMOUNT,
  addAmount,
  formatWon,
  isValidAmount,
  parseAmountInput,
  shortWon,
} from './money.js'

describe('parseAmountInput', () => {
  it('쉼표와 기호를 빼고 정수로 읽는다', () => {
    expect(parseAmountInput('12,000')).toBe(12000)
    expect(parseAmountInput('₩ 3,500,000원')).toBe(3500000)
    expect(parseAmountInput('007')).toBe(7)
  })

  it('빈 입력은 null', () => {
    expect(parseAmountInput('')).toBeNull()
    expect(parseAmountInput(',')).toBeNull()
  })

  it('최대 금액을 넘으면 거부한다', () => {
    expect(parseAmountInput(String(MAX_AMOUNT))).toBe(MAX_AMOUNT)
    expect(parseAmountInput(String(MAX_AMOUNT + 1))).toBeUndefined()
    expect(parseAmountInput('99999999999999999999')).toBeUndefined()
  })
})

describe('addAmount', () => {
  it('빈 값에서 시작해 더하고 최대 금액에서 멈춘다', () => {
    expect(addAmount(null, 1000)).toBe(1000)
    expect(addAmount(4000, 10000)).toBe(14000)
    expect(addAmount(MAX_AMOUNT - 10, 10000)).toBe(MAX_AMOUNT)
  })
})

describe('금액 검증과 표시', () => {
  it('양의 정수만 받는다', () => {
    expect(isValidAmount(1)).toBe(true)
    expect(isValidAmount(0)).toBe(false)
    expect(isValidAmount(-100)).toBe(false)
    expect(isValidAmount(10.5)).toBe(false)
    expect(isValidAmount(MAX_AMOUNT + 1)).toBe(false)
  })

  it('천 단위 쉼표와 원을 붙인다', () => {
    expect(formatWon(1234567)).toBe('1,234,567원')
  })
})

describe('shortWon', () => {
  it('1만 원 미만은 그대로, 이상은 만·억 단위로 줄인다', () => {
    const cases: [number, string][] = [
      [0, '0'],
      [4500, '4,500'],
      [9999, '9,999'],
      [10000, '1만'],
      [12000, '1.2만'],
      [125000, '12.5만'],
      [99999, '10만'],
      [999999, '100만'],
      [3500000, '350만'],
      [12340000, '1234만'],
      [100000000, '1억'],
      [150000000, '1.5억'],
      [MAX_AMOUNT, '21억'],
    ]
    for (const [amount, expected] of cases) expect(shortWon(amount)).toBe(expected)
  })
})
