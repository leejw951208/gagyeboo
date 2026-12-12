import { freshLedgerState } from '@gagyeboo/shared/ledger'
import { describe, expect, it } from 'vitest'
import { localCategoryId, readLocalLedger } from './localLedger'

// 장부는 이제 서버에 있다. 브라우저 저장소에 남은 옛 장부를 읽는 일만 여기서 본다(옛 기록 옮기기에 쓴다)

const defaultCategories = () => freshLedgerState(localCategoryId).categories

describe('브라우저 저장소의 옛 장부 읽기', () => {
  it('기본 분류는 예전과 같은 id(expense-1 …)였다', () => {
    const categories = defaultCategories()
    expect(categories.find((c) => c.name === '외식')?.id).toBe('expense-2')
    expect(categories.find((c) => c.name === '급여')?.id).toBe('income-1')
  })

  it('예전 데이터에 새 필드를 채워 읽는다', () => {
    const state = readLocalLedger(
      JSON.stringify({
        version: 1,
        categories: defaultCategories(),
        transactions: [
          {
            id: 'old',
            type: 'expense',
            amount: 1000,
            date: '2026-11-01',
            categoryId: 'expense-1',
            paymentMethod: null,
            memo: null,
            createdAt: 'x',
            updatedAt: 'x',
            deletedAt: null,
          },
        ],
      }),
    )
    expect(state?.recurringRules).toEqual([])
    expect(state?.allocations).toEqual([])
    // 가맹점은 붙여넣기 인식과 함께 생겼다. 브라우저 저장소 시절의 내역에는 없다(= 가맹점 없음)
    expect(state?.transactions[0]).toMatchObject({
      id: 'old',
      recurringRuleId: null,
      occurrenceDate: null,
      merchant: null,
    })
    // 누구 몫도 없었다(= 공용)
    expect(state?.transactions[0].owner).toBe('shared')
  })

  it('몫 칸이 없던 반복 이력은 공용으로, 둔 몫은 그대로 읽는다', () => {
    const value = { from: '2026-10-25', type: 'income', amount: 1, categoryId: 'income-1', paymentMethod: null, memo: null }
    const state = readLocalLedger(
      JSON.stringify({
        version: 1,
        categories: defaultCategories(),
        transactions: [],
        recurringRules: [
          {
            id: 'r',
            frequency: 'monthly',
            anchorDate: '2026-10-25',
            endMonth: null,
            values: [value, { ...value, from: '2026-11-25', owner: 'iseo' }],
            createdAt: 'x',
            updatedAt: 'x',
          },
        ],
      }),
    )
    expect(state?.recurringRules[0].values.map((v) => v.owner)).toEqual(['shared', 'iseo'])
  })

  it('아이콘·색 칸이 없던 분류는 기본 모양(null)으로 읽는다', () => {
    const categories = defaultCategories().map(({ icon: _i, color: _c, ...c }) => c)
    const state = readLocalLedger(JSON.stringify({ version: 1, categories, transactions: [] }))
    expect(state?.categories).toHaveLength(categories.length)
    expect(state?.categories.every((c) => c.icon === null && c.color === null)).toBe(true)
  })

  it('한도 칸이 없던 분류는 한도 없음(null)으로 읽는다', () => {
    const categories = defaultCategories().map(({ monthlyLimit: _l, ...c }) => c)
    const state = readLocalLedger(JSON.stringify({ version: 1, categories, transactions: [] }))
    expect(state?.categories).toHaveLength(categories.length)
    expect(state?.categories.every((c) => c.monthlyLimit === null)).toBe(true)
  })

  it('예전에 숨긴 분류는 숨김 칸을 걷어 낸다', () => {
    const categories = defaultCategories().map((c) =>
      c.id === 'expense-10' ? { ...c, hidden: true } : c,
    )
    const state = readLocalLedger(JSON.stringify({ version: 1, categories, transactions: [] }))
    const read = state?.categories.find((c) => c.id === 'expense-10')
    expect(read).toBeDefined()
    expect(read).not.toHaveProperty('hidden')
  })

  it('예전 모양의 분배(분류를 묶던 항목)는 이 장부의 합계 제외 분류로 다섯 줄(고정 0원)로 바꿔 읽는다', () => {
    const categories = defaultCategories()
    const id = (name: string) => categories.find((c) => c.type === 'expense' && c.name === name)!.id
    const state = readLocalLedger(
      JSON.stringify({
        version: 1,
        categories,
        transactions: [],
        allocations: [
          {
            from: '2026-11',
            groups: [
              // 하루 금액 보기 칸이 없던 예전 분배: 이름이 생활비인 항목만 켜진 것으로 본다
              { id: 'g1', name: '생활비', amount: 500_000, categoryIds: [id('식비'), id('외식')] },
              { id: 'g2', name: '고정비', amount: 810_000, categoryIds: [id('주거·관리비')] },
              { id: 'g3', name: '저축', amount: 1_500_000, categoryIds: [id('저축')] },
              { id: 'g4', name: '진우 용돈', amount: 700_000, categoryIds: [], owner: 'jinwoo' },
            ],
          },
        ],
      }),
    )
    expect(state?.allocations).toEqual([
      {
        from: '2026-11',
        lines: [
          { line: 'shared', amount: 1_310_000, daily: true },
          { line: 'jinwoo', amount: 700_000, daily: false },
          { line: 'iseo', amount: 0, daily: false },
          { line: 'fixed', amount: 0 },
          { line: 'saving', amount: 1_500_000 },
        ],
      },
    ])
  })

  it('고정 줄 전의 네 줄로 저장된 분배는 고정 줄을 0원으로 채워 읽는다', () => {
    const lines = [
      { line: 'shared', amount: 1_310_000, daily: true },
      { line: 'jinwoo', amount: 700_000, daily: false },
      { line: 'iseo', amount: 500_000, daily: false },
      { line: 'saving', amount: 1_500_000 },
    ]
    const state = readLocalLedger(
      JSON.stringify({
        version: 1,
        categories: defaultCategories(),
        transactions: [],
        allocations: [{ from: '2026-12', lines }],
      }),
    )
    expect(state?.allocations).toEqual([
      {
        from: '2026-12',
        lines: [...lines.slice(0, 3), { line: 'fixed', amount: 0 }, lines[3]],
      },
    ])
  })

  it('반복 항목 칸이 null이어도 읽는다', () => {
    const state = readLocalLedger(
      JSON.stringify({ version: 1, categories: defaultCategories(), transactions: [], recurringRules: null }),
    )
    expect(state?.recurringRules).toEqual([])
  })

  it('깨졌거나 모양이 다른 값은 null', () => {
    expect(readLocalLedger('{not json')).toBeNull()
    expect(readLocalLedger(JSON.stringify({ version: 2, categories: [], transactions: [] }))).toBeNull()
    expect(readLocalLedger(JSON.stringify({ version: 1, categories: [] }))).toBeNull()
    expect(readLocalLedger('null')).toBeNull()
  })
})
