import type { DraftLookup, Transaction } from '@gagyeboo/shared/ledger'
import { describe, expect, it } from 'vitest'
import {
  buildCards,
  cancelQuestion,
  cardErrors,
  draftQueries,
  savedCount,
  toApply,
  type CreateCard,
  type DraftCard,
} from './pasteDrafts'
import type { ParsedMessage } from './smsParse'

const message = (over: Partial<ParsedMessage> = {}): ParsedMessage => ({
  raw: '[Web발신]\n신한카드(1234)승인 홍*동 12,000원 12/03 14:22 스타벅스',
  amount: 12_000,
  type: 'expense',
  date: '2026-12-03',
  merchant: '스타벅스',
  paymentMethod: '신한카드',
  cancel: false,
  ...over,
})

const tx = (over: Partial<Transaction> = {}): Transaction => ({
  id: 't-1',
  type: 'expense',
  amount: 12_000,
  date: '2026-12-03',
  categoryId: 'c-dining',
  paymentMethod: null,
  memo: null,
  merchant: '스타벅스',
  owner: 'shared',
  excludeFromTotal: false,
  recurringRuleId: null,
  occurrenceDate: null,
  createdAt: 'x',
  updatedAt: 'x',
  deletedAt: null,
  ...over,
})

const lookup = (over: Partial<DraftLookup> = {}): DraftLookup => ({
  suggestedCategoryId: null,
  duplicates: [],
  original: null,
  ...over,
})

describe('맞춰 보기에 보낼 것', () => {
  it('인식한 문자의 해석 결과(유형·금액·날짜·가맹점·취소 여부)만 보낸다. 원문·결제수단은 보내지 않는다', () => {
    const queries = draftQueries([message(), message({ amount: null }), message({ cancel: true, merchant: null })])
    expect(queries).toEqual([
      { type: 'expense', amount: 12_000, date: '2026-12-03', merchant: '스타벅스', cancel: false },
      { type: 'expense', amount: 12_000, date: '2026-12-03', merchant: null, cancel: true },
    ])
    expect(JSON.stringify(queries)).not.toContain('Web발신')
  })
})

describe('초안 카드 만들기', () => {
  it('인식한 문자는 저장 카드: 추천 분류를 미리 고르고 체크해 둔다. 중복이면 체크를 꺼 둔다', () => {
    const cards = buildCards(
      [message(), message({ amount: 4_500, merchant: '이디야' })],
      [lookup({ suggestedCategoryId: 'c-dining', duplicates: [tx()] }), lookup()],
      'shared',
    )
    expect(cards).toEqual([
      {
        kind: 'create',
        key: 'm-0',
        checked: false,
        duplicate: true,
        type: 'expense',
        amount: 12_000,
        date: '2026-12-03',
        merchant: '스타벅스',
        categoryId: 'c-dining',
        paymentMethod: '신한카드',
        memo: '',
        owner: 'shared',
        excludeFromTotal: false,
        error: null,
      },
      expect.objectContaining({ kind: 'create', checked: true, duplicate: false, categoryId: null, merchant: '이디야' }),
    ])
  })

  it('저장 카드의 누구 몫은 넘긴 처음 값(이 기기에서 마지막으로 고른 몫)으로 시작한다', () => {
    const cards = buildCards([message(), message({ cancel: true })], [lookup(), lookup()], 'iseo')
    expect(cards[0]).toMatchObject({ kind: 'create', owner: 'iseo' })
    // 취소 카드는 새 내역을 만들지 않으므로 몫이 없다
    expect(cards[1]).not.toHaveProperty('owner')
  })

  it('취소 문자는 새 내역을 만들지 않는 카드: 원래 내역을 찾았으면 체크해 두고, 못 찾았으면 저장할 것이 없다', () => {
    const original = tx()
    const cards = buildCards(
      [message({ cancel: true }), message({ cancel: true, amount: 99_000 })],
      [lookup({ original: { action: 'trash', transaction: original } }), lookup()],
      'shared',
    )
    expect(cards).toEqual([
      {
        kind: 'cancel',
        key: 'm-0',
        checked: true,
        amount: 12_000,
        date: '2026-12-03',
        merchant: '스타벅스',
        original: { action: 'trash', transaction: original },
      },
      expect.objectContaining({ kind: 'cancel', checked: false, original: null }),
    ])
  })

  it('인식하지 못한 문자는 원문과 찾은 값을 담고, 맞춰 본 결과는 인식한 문자에만 순서대로 붙인다', () => {
    const raw = '[Web발신]\n[신한카드] 결제일 안내입니다.'
    const cards = buildCards(
      [message({ amount: null, raw, merchant: null }), message({ merchant: '이디야' })],
      [lookup({ suggestedCategoryId: 'c-cafe' })],
      'shared',
    )
    expect(cards[0]).toEqual({
      kind: 'unrecognized',
      key: 'm-0',
      raw,
      type: 'expense',
      date: '2026-12-03',
      merchant: null,
      paymentMethod: '신한카드',
    })
    expect(cards[1]).toMatchObject({ kind: 'create', merchant: '이디야', categoryId: 'c-cafe' })
    // 인식한 카드는 원문을 들고 있지 않는다
    expect(cards[1]).not.toHaveProperty('raw')
  })
})

describe('저장', () => {
  const create = (over: Partial<CreateCard> = {}): CreateCard => ({
    kind: 'create',
    key: 'm-0',
    checked: true,
    duplicate: false,
    type: 'expense',
    amount: 12_000,
    date: '2026-12-03',
    merchant: ' 스타벅스 ',
    categoryId: 'c-dining',
    paymentMethod: ' 신한카드 ',
    memo: '  ',
    owner: 'shared',
    excludeFromTotal: false,
    error: null,
    ...over,
  })
  const trashCard: DraftCard = {
    kind: 'cancel',
    key: 'm-1',
    checked: true,
    amount: 12_000,
    date: '2026-12-03',
    merchant: '스타벅스',
    original: { action: 'trash', transaction: tx({ id: 't-trash' }) },
  }
  const reduceCard: DraftCard = {
    kind: 'cancel',
    key: 'm-2',
    checked: true,
    amount: 4_000,
    date: '2026-12-03',
    merchant: '스타벅스',
    original: { action: 'reduce', transaction: tx({ id: 't-reduce', amount: 12_000 }), newAmount: 8_000 },
  }
  const notFound: DraftCard = { ...trashCard, key: 'm-3', checked: false, original: null }
  const unrecognized: DraftCard = {
    kind: 'unrecognized',
    key: 'm-4',
    raw: '원문',
    type: 'expense',
    date: '2026-12-03',
    merchant: null,
    paymentMethod: null,
  }

  it('체크한 카드만 센다(원래 내역을 못 찾은 취소·인식하지 못한 문자는 저장할 것이 없다)', () => {
    expect(savedCount([create(), create({ key: 'x', checked: false }), trashCard, reduceCard, notFound, unrecognized])).toBe(3)
    expect(savedCount([{ ...trashCard, checked: false }, notFound, unrecognized])).toBe(0)
  })

  it('체크한 카드를 한 번에 저장할 본문으로: 만들기·휴지통·줄이기. 글자는 다듬고 빈칸은 null', () => {
    expect(
      toApply([create(), create({ key: 'x', checked: false }), trashCard, reduceCard, notFound, unrecognized], []),
    ).toEqual({
      create: [
        {
          type: 'expense',
          amount: 12_000,
          date: '2026-12-03',
          categoryId: 'c-dining',
          paymentMethod: '신한카드',
          memo: null,
          merchant: '스타벅스',
          owner: 'shared',
          excludeFromTotal: false,
        },
      ],
      trash: ['t-trash'],
      reduce: [{ id: 't-reduce', newAmount: 8_000 }],
    })
    expect(toApply([create({ merchant: '  ', paymentMethod: '', memo: ' 커피 ' })], []).create[0]).toMatchObject({
      merchant: null,
      paymentMethod: null,
      memo: '커피',
    })
    // 카드마다 고른 몫을 담는다
    expect(
      toApply([create({ owner: 'jinwoo' }), create({ key: 'y', owner: 'iseo' })], []).create.map((c) => c.owner),
    ).toEqual(['jinwoo', 'iseo'])
  })

  it('지출 1건 합계 제외는 체크한 지출 카드만 켜고, 고른 분류가 이미 합계 제외거나 수입이면 끈다', () => {
    const categories = [
      { id: 'c-dining', excludeFromTotal: false },
      { id: 'c-saving', excludeFromTotal: true },
      { id: 'c-salary', excludeFromTotal: false },
    ]
    const body = toApply(
      [
        create({ key: 'a', excludeFromTotal: true }),
        create({ key: 'b' }),
        create({ key: 'c', categoryId: 'c-saving', excludeFromTotal: true }),
        create({ key: 'd', type: 'income', categoryId: 'c-salary', excludeFromTotal: true }),
      ],
      categories,
    )
    expect(body.create.map((c) => c.excludeFromTotal)).toEqual([true, false, false, false])
  })

  it('체크한 저장 카드에 빠진 것이 있으면 그 카드에 알린다(금액 → 분류 → 날짜)', () => {
    const errors = cardErrors([
      create({ key: 'a', categoryId: null }),
      create({ key: 'b', amount: null }),
      create({ key: 'c', date: '2026-02-30' }),
      create({ key: 'd', checked: false, categoryId: null }),
      create({ key: 'e' }),
      trashCard,
    ])
    expect(errors).toEqual(
      new Map([
        ['a', '카테고리를 고르세요.'],
        ['b', '금액을 입력하세요.'],
        ['c', '날짜를 확인하세요.'],
      ]),
    )
  })
})

describe('취소 카드의 물음', () => {
  it('휴지통이면 원래 내역(날짜 가맹점 금액)을, 줄이기면 줄인 뒤 금액을 묻는다', () => {
    expect(cancelQuestion({ action: 'trash', transaction: tx() })).toBe(
      '원래 내역(12월 3일 스타벅스 12,000원)을 휴지통으로 보낼까요?',
    )
    expect(cancelQuestion({ action: 'reduce', transaction: tx({ amount: 12_000 }), newAmount: 8_000 })).toBe(
      '원래 내역을 8,000원으로 줄일까요?',
    )
  })
})
