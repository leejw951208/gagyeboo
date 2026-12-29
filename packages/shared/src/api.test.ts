import { describe, expect, it } from 'vitest'
import {
  applyDraftsSchema,
  importLedgerSchema,
  lookupDraftsSchema,
  isoDateSchema,
  newRecurringRuleSchema,
  newTransactionSchema,
  ruleContentSchema,
  saveAllocationSchema,
  searchQuerySchema,
  transactionIdsSchema,
  transactionInputSchema,
  updateRecurringRuleSchema,
  yearMonthSchema,
} from './api.js'

const firstMessage = (result: { success: boolean; error?: { issues: { message: string }[] } }) =>
  result.error?.issues[0]?.message

const lunch = {
  type: 'expense',
  amount: 12_000,
  date: '2026-11-28',
  categoryId: 'expense-2',
  paymentMethod: '신한카드',
  memo: null,
}

describe('경로의 날짜·달', () => {
  it('달력에 있는 날짜만 받는다', () => {
    expect(isoDateSchema.safeParse('2026-02-28').success).toBe(true)
    for (const bad of ['2026-02-30', '2026-2-28', '20260228', '', undefined]) {
      expect(firstMessage(isoDateSchema.safeParse(bad))).toBe('날짜를 확인하세요.')
    }
  })

  it('달은 YYYY-MM, 1~12월만 받는다', () => {
    expect(yearMonthSchema.safeParse('2026-12').success).toBe(true)
    for (const bad of ['2026-13', '2026-00', '2026-1', '2026-11-01', undefined]) {
      expect(firstMessage(yearMonthSchema.safeParse(bad))).toBe('날짜를 확인하세요.')
    }
  })
})

describe('검색어', () => {
  it('문자열 하나만 받는다. 길이와 앞뒤 공백은 장부 코어 몫', () => {
    for (const q of ['점심', '', '   ', '가'.repeat(51)]) expect(searchQuerySchema.safeParse(q).success).toBe(true)
    for (const bad of [undefined, ['a', 'b'], 1]) {
      expect(firstMessage(searchQuerySchema.safeParse(bad))).toBe('검색어를 입력하세요.')
    }
  })
})

describe('거래 입력', () => {
  it('모양만 본다: 금액 범위·분류가 있는지·날짜가 달력에 있는지는 장부 코어 몫', () => {
    expect(transactionInputSchema.safeParse({ ...lunch, amount: 0 }).success).toBe(true)
    expect(transactionInputSchema.safeParse({ ...lunch, categoryId: 'nope' }).success).toBe(true)
    expect(transactionInputSchema.safeParse({ ...lunch, date: '2026-02-30' }).success).toBe(true)
  })

  it('정수가 아닌 금액, 잘못된 유형, 모르는 필드는 막는다(문구는 장부 코어와 같게)', () => {
    expect(firstMessage(transactionInputSchema.safeParse({ ...lunch, amount: 1.5 }))).toBe(
      '금액을 1원 이상 정수로 입력하세요.',
    )
    expect(firstMessage(transactionInputSchema.safeParse({ ...lunch, amount: '1' }))).toBe(
      '금액을 1원 이상 정수로 입력하세요.',
    )
    expect(firstMessage(transactionInputSchema.safeParse({ ...lunch, type: 'transfer' }))).toBe(
      '수입인지 지출인지 고르세요.',
    )
    expect(transactionInputSchema.safeParse({ ...lunch, source: 'sms' }).success).toBe(false)
  })

  it('결제수단·메모는 빠지면 null', () => {
    const { paymentMethod: _p, memo: _m, ...rest } = lunch
    expect(transactionInputSchema.parse(rest)).toEqual({ ...rest, paymentMethod: null, memo: null })
  })

  it('가맹점은 빠지면 빠진 채로 둔다(새 내역은 null, 고치기는 그대로: 장부 코어 몫). null·글자는 그대로', () => {
    expect(transactionInputSchema.parse(lunch)).not.toHaveProperty('merchant')
    expect(transactionInputSchema.parse({ ...lunch, merchant: null }).merchant).toBeNull()
    expect(transactionInputSchema.parse({ ...lunch, merchant: ' 스타벅스 ' }).merchant).toBe(' 스타벅스 ')
    for (const bad of [1, true, ['스타벅스']]) {
      expect(firstMessage(transactionInputSchema.safeParse({ ...lunch, merchant: bad }))).toBe(
        '가맹점을 확인하세요.',
      )
    }
  })

  it('몫은 빠지면 빠진 채로 둔다(새 내역은 공용, 고치기는 그대로: 장부 코어 몫). 진우·이서·공용만 받는다', () => {
    expect(transactionInputSchema.parse(lunch)).not.toHaveProperty('owner')
    for (const owner of ['jinwoo', 'iseo', 'shared']) {
      expect(transactionInputSchema.parse({ ...lunch, owner }).owner).toBe(owner)
      expect(newTransactionSchema.parse({ ...lunch, owner }).owner).toBe(owner)
    }
    for (const bad of ['mom', '진우', 'Jinwoo', '', null, 1]) {
      expect(firstMessage(transactionInputSchema.safeParse({ ...lunch, owner: bad })), String(bad)).toBe(
        '누구 몫인지 고르세요.',
      )
      expect(firstMessage(newTransactionSchema.safeParse({ ...lunch, owner: bad }))).toBe('누구 몫인지 고르세요.')
    }
  })

  it('지출 1건 합계 제외는 빠지면 빠진 채로 둔다(새 내역은 false, 고치기는 그대로: 장부 코어 몫). boolean만 받는다', () => {
    expect(transactionInputSchema.parse(lunch)).not.toHaveProperty('excludeFromTotal')
    for (const value of [true, false]) {
      expect(transactionInputSchema.parse({ ...lunch, excludeFromTotal: value }).excludeFromTotal).toBe(value)
      expect(newTransactionSchema.parse({ ...lunch, excludeFromTotal: value }).excludeFromTotal).toBe(value)
    }
    for (const bad of ['true', 1, null]) {
      expect(firstMessage(transactionInputSchema.safeParse({ ...lunch, excludeFromTotal: bad })), String(bad)).toBe(
        '지출 합계에 넣을지 확인하세요.',
      )
    }
  })

  it('새 내역 만들기는 화면이 정한 id(uuid)를 선택으로 받는다. 고치기 본문(거래 입력)은 id를 받지 않는다', () => {
    const id = '0b5e7a52-3c1d-4f6e-9a8b-7c6d5e4f3a21'
    expect(newTransactionSchema.parse({ ...lunch, id })).toEqual({ ...lunch, id })
    expect(newTransactionSchema.parse(lunch)).toEqual(lunch)
    expect(newTransactionSchema.parse(lunch)).not.toHaveProperty('id')
    // 나머지 칸은 거래 입력과 같다
    expect(firstMessage(newTransactionSchema.safeParse({ ...lunch, id, amount: 1.5 }))).toBe(
      '금액을 1원 이상 정수로 입력하세요.',
    )
    expect(newTransactionSchema.safeParse({ ...lunch, id, source: 'sms' }).success).toBe(false)
    expect(transactionInputSchema.safeParse({ ...lunch, id }).success).toBe(false)
  })

  it('새 내역 id 모양이 틀리면 내역 id를 확인하세요', () => {
    for (const bad of ['', 'nope', 'expense-1', 'rule:x:2026-12-25', 1, null, '0b5e7a52-3c1d-4f6e-9a8b']) {
      expect(firstMessage(newTransactionSchema.safeParse({ ...lunch, id: bad }))).toBe('내역 id를 확인하세요.')
    }
  })

  it('회차 내용은 날짜와 가맹점이 없다', () => {
    const { date: _d, ...content } = lunch
    expect(ruleContentSchema.parse(content)).toEqual(content)
    expect(ruleContentSchema.safeParse(lunch).success).toBe(false)
    expect(ruleContentSchema.safeParse({ ...content, merchant: null }).success).toBe(false)
  })

  it('회차 내용에는 몫·합계 제외가 있다(빠지면 빠진 채로)', () => {
    const { date: _d, ...content } = lunch
    expect(ruleContentSchema.parse(content)).not.toHaveProperty('excludeFromTotal')
    expect(ruleContentSchema.parse({ ...content, excludeFromTotal: true }).excludeFromTotal).toBe(true)
    expect(ruleContentSchema.parse(content)).not.toHaveProperty('owner')
    expect(ruleContentSchema.parse({ ...content, owner: 'jinwoo' }).owner).toBe('jinwoo')
    expect(firstMessage(ruleContentSchema.safeParse({ ...content, owner: 'mom' }))).toBe('누구 몫인지 고르세요.')
  })
})

describe('여러 건 지우기·되살리기의 id 목록', () => {
  it('1~500개의 문자열을 받고, 같은 id는 한 번으로 본다', () => {
    expect(transactionIdsSchema.parse({ ids: ['a', 'b', 'a'] })).toEqual({ ids: ['a', 'b'] })
    const many = Array.from({ length: 500 }, (_, i) => `id-${i}`)
    expect(transactionIdsSchema.parse({ ids: many }).ids).toHaveLength(500)
  })

  it('비었거나 모양이 틀리면 내역을 고르라고, 500개를 넘으면 한도를 알린다', () => {
    for (const bad of [{ ids: [] }, {}, { ids: 'a' }, { ids: [1] }, { ids: [null] }, ['a'], null]) {
      expect(firstMessage(transactionIdsSchema.safeParse(bad))).toBe('내역을 고르세요.')
    }
    const tooMany = Array.from({ length: 501 }, (_, i) => `id-${i}`)
    expect(firstMessage(transactionIdsSchema.safeParse({ ids: tooMany }))).toBe(
      '한 번에 500건까지 할 수 있어요.',
    )
    expect(transactionIdsSchema.safeParse({ ids: ['a'], all: true }).success).toBe(false)
  })
})

describe('붙여넣기 초안 맞춰 보기', () => {
  const draft = { type: 'expense', amount: 12_000, date: '2026-12-03', merchant: '스타벅스', cancel: false }

  it('해석 결과(유형·금액·날짜·가맹점·취소 여부)만 1~50건 받는다. 가맹점은 빠지면 null, 취소 여부는 false', () => {
    expect(lookupDraftsSchema.parse({ items: [draft] })).toEqual({ items: [draft] })
    const { merchant: _m, cancel: _c, ...bare } = draft
    expect(lookupDraftsSchema.parse({ items: [bare] })).toEqual({ items: [{ ...bare, merchant: null, cancel: false }] })
    expect(lookupDraftsSchema.parse({ items: Array.from({ length: 50 }, () => draft) }).items).toHaveLength(50)
  })

  it('비었거나 50건을 넘거나 모양이 틀리면 막는다. 원문 같은 모르는 칸도 막는다', () => {
    for (const bad of [{ items: [] }, {}, { items: 'x' }, null]) {
      expect(firstMessage(lookupDraftsSchema.safeParse(bad))).toBe('맞춰 볼 내역이 없어요.')
    }
    expect(firstMessage(lookupDraftsSchema.safeParse({ items: Array.from({ length: 51 }, () => draft) }))).toBe(
      '한 번에 50건까지 할 수 있어요.',
    )
    expect(firstMessage(lookupDraftsSchema.safeParse({ items: [{ ...draft, amount: 1.5 }] }))).toBe(
      '금액을 1원 이상 정수로 입력하세요.',
    )
    expect(firstMessage(lookupDraftsSchema.safeParse({ items: [{ ...draft, type: 'transfer' }] }))).toBe(
      '수입인지 지출인지 고르세요.',
    )
    expect(firstMessage(lookupDraftsSchema.safeParse({ items: [{ ...draft, cancel: 'yes' }] }))).toBe(
      '취소 여부를 확인하세요.',
    )
    expect(firstMessage(lookupDraftsSchema.safeParse({ items: [{ ...draft, merchant: 1 }] }))).toBe(
      '가맹점을 확인하세요.',
    )
    expect(lookupDraftsSchema.safeParse({ items: [{ ...draft, raw: '[Web발신] ...' }] }).success).toBe(false)
    expect(lookupDraftsSchema.safeParse({ items: [draft], text: '...' }).success).toBe(false)
  })
})

describe('붙여넣기 초안 한 번에 저장', () => {
  it('만들기(거래 입력)·휴지통 id·줄이기를 받는다. 빠진 목록은 빈 목록, 같은 휴지통 id는 한 번', () => {
    expect(applyDraftsSchema.parse({ create: [lunch] })).toEqual({ create: [lunch], trash: [], reduce: [] })
    expect(applyDraftsSchema.parse({ trash: ['a', 'a'], reduce: [{ id: 'b', newAmount: 8_000 }] })).toEqual({
      create: [],
      trash: ['a'],
      reduce: [{ id: 'b', newAmount: 8_000 }],
    })
    expect(applyDraftsSchema.parse({ create: [{ ...lunch, merchant: '스타벅스' }] }).create[0].merchant).toBe(
      '스타벅스',
    )
    expect(applyDraftsSchema.parse({ create: [{ ...lunch, owner: 'iseo' }] }).create[0].owner).toBe('iseo')
    expect(firstMessage(applyDraftsSchema.safeParse({ create: [{ ...lunch, owner: 'x' }] }))).toBe(
      '누구 몫인지 고르세요.',
    )
  })

  it('저장할 것이 없거나 목록마다 50건을 넘거나 모양이 틀리면 막는다', () => {
    for (const bad of [{}, { create: [], trash: [], reduce: [] }, null, { create: 'x' }]) {
      expect(firstMessage(applyDraftsSchema.safeParse(bad))).toBe('저장할 내역을 고르세요.')
    }
    expect(firstMessage(applyDraftsSchema.safeParse({ create: Array.from({ length: 51 }, () => lunch) }))).toBe(
      '한 번에 50건까지 할 수 있어요.',
    )
    expect(firstMessage(applyDraftsSchema.safeParse({ create: [{ ...lunch, amount: '1' }] }))).toBe(
      '금액을 1원 이상 정수로 입력하세요.',
    )
    expect(firstMessage(applyDraftsSchema.safeParse({ reduce: [{ id: 'b', newAmount: 1.5 }] }))).toBe(
      '금액을 1원 이상 정수로 입력하세요.',
    )
    expect(firstMessage(applyDraftsSchema.safeParse({ trash: [1] }))).toBe('내역을 고르세요.')
    expect(applyDraftsSchema.safeParse({ create: [lunch], memo: '원문' }).success).toBe(false)
    expect(applyDraftsSchema.safeParse({ reduce: [{ id: 'b', newAmount: 1, amount: 2 }] }).success).toBe(false)
  })
})

describe('반복 입력', () => {
  it('주기와 종료 달을 본다. 종료는 빠지면 계속(null), 말일 여부는 빠지면 false', () => {
    expect(newRecurringRuleSchema.parse({ frequency: 'monthly', transaction: lunch })).toEqual({
      frequency: 'monthly',
      endMonth: null,
      monthEnd: false,
      transaction: lunch,
    })
    expect(
      newRecurringRuleSchema.parse({ frequency: 'monthly', monthEnd: true, transaction: lunch }).monthEnd,
    ).toBe(true)
    expect(
      firstMessage(newRecurringRuleSchema.safeParse({ frequency: 'monthly', monthEnd: 'yes', transaction: lunch })),
    ).toBe('매월 말일 여부를 확인하세요.')
    expect(
      firstMessage(newRecurringRuleSchema.safeParse({ frequency: 'weekly', endMonth: null, transaction: lunch })),
    ).toBe('기록 주기를 고르세요.')
    expect(
      firstMessage(
        newRecurringRuleSchema.safeParse({ frequency: 'monthly', endMonth: '2026-13', transaction: lunch }),
      ),
    ).toBe('날짜를 확인하세요.')
  })

  it('반복 만들기·고치기의 내용에 몫을 담는다', () => {
    const { date: _d, ...content } = lunch
    expect(
      newRecurringRuleSchema.parse({ frequency: 'monthly', transaction: { ...lunch, owner: 'jinwoo' } }).transaction
        .owner,
    ).toBe('jinwoo')
    expect(
      firstMessage(newRecurringRuleSchema.safeParse({ frequency: 'monthly', transaction: { ...lunch, owner: 'x' } })),
    ).toBe('누구 몫인지 고르세요.')
    expect(
      updateRecurringRuleSchema.parse({ content: { ...content, owner: 'iseo' }, endMonth: null }).content?.owner,
    ).toBe('iseo')
  })

  it('반복 고치기는 내용과 종료를 모두 보내야 한다(종료가 모르게 사라지지 않게)', () => {
    expect(updateRecurringRuleSchema.safeParse({ content: null, endMonth: null }).success).toBe(true)
    expect(updateRecurringRuleSchema.safeParse({ content: null }).success).toBe(false)
    expect(updateRecurringRuleSchema.safeParse({ endMonth: '2027-01' }).success).toBe(false)
  })
})

describe('분배 저장', () => {
  const lines = [
    { line: 'shared', amount: 500_000, daily: true },
    { line: 'jinwoo', amount: 700_000, daily: false },
    { line: 'iseo', amount: 500_000, daily: false },
    { line: 'fixed', amount: 810_000 },
    { line: 'saving', amount: 1_500_000 },
  ]

  it('다섯 줄(공용·진우·이서·고정·저축·투자)을 받는다. 하루 금액 보기는 빠지면 값 없이 둔다', () => {
    expect(saveAllocationSchema.parse({ lines })).toEqual({ lines })
    expect(saveAllocationSchema.parse({ lines }).lines[3]).not.toHaveProperty('daily')
    expect(saveAllocationSchema.parse({ lines }).lines[4]).not.toHaveProperty('daily')
  })

  it('줄 수·같은 줄 두 번은 모양으로 막지 않는다(장부 코어가 막는다)', () => {
    expect(saveAllocationSchema.safeParse({ lines: lines.slice(0, 2) }).success).toBe(true)
    expect(saveAllocationSchema.safeParse({ lines: [...lines, lines[0]] }).success).toBe(true)
  })

  it('모르는 줄은 장부 코어와 같은 문구로 막는다', () => {
    for (const line of ['invest', '공용', '고정비', null, 1]) {
      expect(firstMessage(saveAllocationSchema.safeParse({ lines: [{ line, amount: 0 }] })), String(line)).toBe(
        '예산 줄을 확인하세요.',
      )
    }
  })

  it('정수가 아닌 계획 금액은 장부 코어와 같은 문구로 막는다', () => {
    expect(firstMessage(saveAllocationSchema.safeParse({ lines: [{ ...lines[0], amount: 1.5 }] }))).toBe(
      '예산 금액을 확인하세요.',
    )
    expect(saveAllocationSchema.safeParse(lines).success).toBe(false)
  })

  it('하루 금액 보기는 참·거짓만 받는다', () => {
    for (const daily of ['true', 1, null]) {
      expect(firstMessage(saveAllocationSchema.safeParse({ lines: [{ ...lines[0], daily }] })), String(daily)).toBe(
        '하루 금액 보기 여부를 확인하세요.',
      )
    }
  })

  it('예전 모양(항목·분류·누구 몫)과 모르는 칸은 받지 않는다', () => {
    const group = { id: null, name: '생활비', amount: 0, categoryIds: ['expense-1'] }
    expect(saveAllocationSchema.safeParse({ groups: [group] }).success).toBe(false)
    expect(saveAllocationSchema.safeParse({ lines: [{ ...lines[0], categoryIds: [] }] }).success).toBe(false)
    expect(saveAllocationSchema.safeParse({ lines: [{ ...lines[1], owner: 'jinwoo' }] }).success).toBe(false)
  })
})

describe('옛 기록 가져오기', () => {
  const stamp = '2026-10-01T00:00:00.000Z'
  const category = {
    id: 'expense-1',
    type: 'expense',
    name: '식비',
    sortOrder: 0,
    excludeFromTotal: false,
    icon: '🍜',
    color: 'red',
    monthlyLimit: 300_000,
  }
  const salary = {
    id: 'income-1',
    type: 'income',
    name: '급여',
    sortOrder: 0,
    excludeFromTotal: false,
    icon: null,
    color: null,
    monthlyLimit: null,
  }
  const tx = {
    ...lunch,
    categoryId: 'expense-1',
    id: 'old-1',
    merchant: '스타벅스',
    owner: 'iseo',
    excludeFromTotal: false,
    recurringRuleId: null,
    occurrenceDate: null,
    createdAt: stamp,
    updatedAt: stamp,
    deletedAt: null,
  }
  const rule = {
    id: 'old-2',
    frequency: 'monthly',
    anchorDate: '2026-09-25',
    endMonth: null,
    monthEnd: false,
    values: [
      {
        from: '2026-09-25',
        type: 'expense',
        amount: 500_000,
        categoryId: 'expense-1',
        paymentMethod: null,
        memo: null,
        owner: 'jinwoo',
        excludeFromTotal: false,
      },
    ],
    createdAt: stamp,
    updatedAt: stamp,
  }
  const allocation = {
    from: '2026-11',
    lines: [
      { line: 'shared', amount: 1_000_000, daily: true },
      { line: 'jinwoo', amount: 0, daily: false },
      { line: 'iseo', amount: 0, daily: false },
      { line: 'fixed', amount: 0 },
      { line: 'saving', amount: 0 },
    ],
  }
  const current = {
    version: 1,
    categories: [category, salary],
    transactions: [
      tx,
      { ...tx, id: 'old-4', merchant: null, owner: 'shared', recurringRuleId: 'old-2', occurrenceDate: '2026-09-25' },
    ],
    recurringRules: [rule],
    allocations: [allocation],
  }

  it('지금 모양의 장부는 그대로 받는다', () => {
    expect(importLedgerSchema.parse(current)).toEqual(current)
  })

  it('아이콘·색 칸이 없는 옛 분류는 기본 모양(null)으로 맞춘다', () => {
    const { icon: _i, color: _c, ...oldCategory } = category
    expect(importLedgerSchema.parse({ ...current, categories: [oldCategory, salary] })).toEqual({
      ...current,
      categories: [{ ...category, icon: null, color: null }, salary],
    })
  })

  it('한도 칸이 없는 옛 분류는 한도 없음(null)으로 맞춘다', () => {
    const { monthlyLimit: _l, ...oldCategory } = category
    expect(importLedgerSchema.parse({ ...current, categories: [oldCategory, salary] })).toEqual({
      ...current,
      categories: [{ ...category, monthlyLimit: null }, salary],
    })
  })

  describe('예전 모양의 분배(분류를 묶던 항목·고정 줄 전의 네 줄)는 다섯 줄로 바꿔 읽는다', () => {
    const saving = { ...category, id: 'expense-12', name: '저축', excludeFromTotal: true, monthlyLimit: null }
    const legacyGroups = [
      { id: 'g1', name: '생활비', amount: 500_000, categoryIds: ['expense-1'] },
      { id: 'g2', name: '고정비', amount: 810_000, categoryIds: [], daily: false },
      { id: 'g3', name: '저축', amount: 1_500_000, categoryIds: ['expense-12'], daily: true },
      { id: 'g4', name: '진우 용돈', amount: 700_000, categoryIds: [], owner: 'jinwoo' },
      { id: 'g5', name: '이서 용돈', amount: 500_000, categoryIds: [], owner: 'iseo', daily: true },
    ]
    const legacy = {
      ...current,
      categories: [category, saving, salary],
      allocations: [{ from: '2026-12', groups: legacyGroups }],
    }

    it('몫 항목은 그 사람 줄, 합계 제외 분류만 묶은 항목은 저축·투자, 나머지는 공용. 금액은 더하고 하루 금액 보기는 하나라도 켜져 있으면', () => {
      expect(importLedgerSchema.parse(legacy).allocations).toEqual([
        {
          from: '2026-12',
          lines: [
            // 생활비(값 없음 → 이름이 생활비라 켜짐) + 고정비
            { line: 'shared', amount: 1_310_000, daily: true },
            { line: 'jinwoo', amount: 700_000, daily: false },
            { line: 'iseo', amount: 500_000, daily: true },
            // 예전 고정비 항목은 공용으로 읽고 고정 줄은 0원. 고정·저축·투자 줄에는 하루 금액 보기가 없다
            { line: 'fixed', amount: 0 },
            { line: 'saving', amount: 1_500_000 },
          ],
        },
      ])
    })

    it('고정 줄 전의 네 줄 모양은 그대로 읽고 고정 줄은 0원으로 채운다', () => {
      const fourLines = allocation.lines.filter((l) => l.line !== 'fixed')
      expect(importLedgerSchema.parse({ ...current, allocations: [{ ...allocation, lines: fourLines }] }).allocations).toEqual([
        allocation,
      ])
    })

    it('지금 모양과 예전 모양이 섞여 있어도 달마다 읽는다', () => {
      const parsed = importLedgerSchema.parse({ ...legacy, allocations: [allocation, ...legacy.allocations] })
      expect(parsed.allocations.map((a) => [a.from, a.lines.map((l) => l.amount)])).toEqual([
        ['2026-11', [1_000_000, 0, 0, 0, 0]],
        ['2026-12', [1_310_000, 700_000, 500_000, 0, 1_500_000]],
      ])
    })

    it('항목이 없는 예전 분배는 다섯 줄 모두 0원', () => {
      const parsed = importLedgerSchema.parse({ ...legacy, allocations: [{ from: '2026-12', groups: [] }] })
      expect(parsed.allocations[0].lines.map((l) => [l.line, l.amount, l.daily ?? null])).toEqual([
        ['shared', 0, false],
        ['jinwoo', 0, false],
        ['iseo', 0, false],
        ['fixed', 0, null],
        ['saving', 0, null],
      ])
    })
  })

  it('말일 여부 칸이 없는 옛 반복은 말일 반복이 아닌 것(false)으로 맞춘다', () => {
    const { monthEnd: _m, ...oldRule } = rule
    expect(importLedgerSchema.parse({ ...current, recurringRules: [oldRule] })).toEqual(current)
  })

  it('가맹점 칸이 없는 옛 내역은 가맹점 없음(null)으로 맞춘다', () => {
    const { merchant: _m, ...oldTx } = tx
    expect(importLedgerSchema.parse({ ...current, transactions: [oldTx] }).transactions).toEqual([
      { ...tx, merchant: null },
    ])
  })

  it('몫 칸이 없거나 null인 옛 내역·반복 이력은 공용으로 맞춘다', () => {
    const { owner: _o, ...oldTx } = tx
    const { owner: _v, ...oldValues } = rule.values[0]
    const parsed = importLedgerSchema.parse({
      ...current,
      transactions: [oldTx, { ...tx, id: 'old-5', owner: null }],
      recurringRules: [{ ...rule, values: [oldValues] }],
    })
    expect(parsed.transactions.map((t) => t.owner)).toEqual(['shared', 'shared'])
    expect(parsed.recurringRules[0].values[0]).toEqual({ ...rule.values[0], owner: 'shared' })
  })

  it('합계 제외 칸이 없거나 null인 옛 내역·반복 이력은 합계에 넣음(false)으로, 켜진 값은 그대로', () => {
    const { excludeFromTotal: _x, ...oldTx } = tx
    const { excludeFromTotal: _v, ...oldValues } = rule.values[0]
    const parsed = importLedgerSchema.parse({
      ...current,
      transactions: [oldTx, { ...tx, id: 'old-5', excludeFromTotal: null }, { ...tx, id: 'old-6', excludeFromTotal: true }],
      recurringRules: [{ ...rule, values: [oldValues] }],
    })
    expect(parsed.transactions.map((t) => t.excludeFromTotal)).toEqual([false, false, true])
    expect(parsed.recurringRules[0].values[0]).toEqual(rule.values[0])
    expect(importLedgerSchema.safeParse({ ...current, transactions: [{ ...tx, excludeFromTotal: 'yes' }] }).success).toBe(
      false,
    )
  })

  it('예전 모양(반복·분배 칸 없음, 분류의 hidden, 내역의 반복·가맹점·몫·합계 제외 칸 없음)은 지금 모양으로 맞춘다', () => {
    const {
      recurringRuleId: _r,
      occurrenceDate: _o,
      merchant: _m,
      owner: _w,
      excludeFromTotal: _x,
      ...oldTx
    } = tx
    const legacy = {
      version: 1,
      categories: [{ ...category, hidden: true }, salary],
      transactions: [oldTx],
    }
    expect(importLedgerSchema.parse(legacy)).toEqual({
      version: 1,
      categories: [category, salary],
      transactions: [{ ...tx, merchant: null, owner: 'shared' }],
      recurringRules: [],
      allocations: [],
    })
    expect(importLedgerSchema.parse({ ...legacy, recurringRules: null, allocations: null })).toMatchObject({
      recurringRules: [],
      allocations: [],
    })
  })

  it('모양이 다르면 한 가지 문구로 막는다. 금액·날짜·참조 같은 규칙은 장부 코어 몫', () => {
    const broken = [
      null,
      [],
      { ...current, version: 2 },
      { ...current, categories: undefined },
      { ...current, transactions: [{ ...tx, amount: '12000' }] },
      { ...current, transactions: [{ ...tx, amount: 1.5 }] },
      { ...current, transactions: [{ ...tx, createdAt: undefined }] },
      { ...current, transactions: [{ ...tx, merchant: 1 }] },
      { ...current, transactions: [{ ...tx, owner: 'mom' }] },
      { ...current, recurringRules: [{ ...rule, values: [{ ...rule.values[0], owner: '진우' }] }] },
      { ...current, categories: [{ ...category, type: 'transfer' }] },
      { ...current, categories: [{ ...category, icon: 1 }] },
      { ...current, categories: [{ ...category, color: 'crimson' }] },
      { ...current, categories: [{ ...category, monthlyLimit: '300000' }] },
      { ...current, categories: [{ ...category, monthlyLimit: 1.5 }] },
      { ...current, allocations: [{ ...allocation, lines: [{ ...allocation.lines[0], daily: 'yes' }] }] },
      { ...current, allocations: [{ ...allocation, lines: [{ ...allocation.lines[0], line: 'invest' }] }] },
      { ...current, allocations: [{ ...allocation, lines: [{ ...allocation.lines[0], amount: 1.5 }] }] },
      { ...current, allocations: [{ from: '2026-11' }] },
      { ...current, recurringRules: [{ ...rule, values: undefined }] },
      { ...current, allocations: [{ from: '2026-11', groups: [{ name: '생활비', amount: 0, categoryIds: [] }] }] },
      {
        ...current,
        allocations: [{ from: '2026-11', groups: [{ id: 'g', name: '생활비', amount: 0, categoryIds: [], daily: 'yes' }] }],
      },
      {
        ...current,
        allocations: [{ from: '2026-11', groups: [{ id: 'g', name: '생활비', amount: 0, categoryIds: [], owner: 'mom' }] }],
      },
    ]
    for (const value of broken) {
      expect(firstMessage(importLedgerSchema.safeParse(value))).toBe('옮길 기록을 읽을 수 없어요.')
    }
    const rules = { ...current, transactions: [{ ...tx, amount: -1, date: '2026-02-30', categoryId: 'nope' }] }
    expect(importLedgerSchema.safeParse(rules).success).toBe(true)
    // 목록 밖의 아이콘도 모양(글자)은 맞다. 장부 코어가 '아이콘을 목록에서 고르세요.'로 막는다
    const icon = { ...current, categories: [{ ...category, icon: '밥' }, salary] }
    expect(importLedgerSchema.safeParse(icon).success).toBe(true)
    // 0원 한도·수입 분류의 한도도 모양(정수)은 맞다. 장부 코어가 막는다
    const limits = { ...current, categories: [{ ...category, monthlyLimit: 0 }, { ...salary, monthlyLimit: 1 }] }
    expect(importLedgerSchema.safeParse(limits).success).toBe(true)
  })
})
