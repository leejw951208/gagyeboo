import { beforeEach, describe, expect, it } from 'vitest'
import {
  LedgerError,
  createLedger,
  freshLedgerState,
  isVirtualEntry,
  uuidV4,
  type LedgerStore,
} from './core.js'
import type {
  AllocationGroup,
  AllocationGroupInput,
  LedgerState,
  RecurringRule,
  RuleContent,
  TransactionInput,
} from './types.js'

// 화면 저장소(apps/web/src/data/localLedger.ts)와 같은 기본 분류 id. 아래 테스트가 'expense-2' 같은 id를 쓴다
const categoryId = (type: 'income' | 'expense', index: number) => `${type}-${index + 1}`

const copy = <T>(value: T): T => JSON.parse(JSON.stringify(value)) as T

/** 메모리 저장소. 읽고 쓸 때 복사해서, 저장하지 않은 변경이 새어 나가지 않게 한다 */
class MemoryStore implements LedgerStore {
  state: LedgerState | null = null
  async load() {
    this.state ??= freshLedgerState(categoryId)
    return copy(this.state)
  }
  async save(state: LedgerState) {
    this.state = copy(state)
  }
}

const lunch: TransactionInput = {
  type: 'expense',
  amount: 12000,
  date: '2026-11-28',
  categoryId: 'expense-2',
  paymentMethod: ' 신한카드 ',
  memo: '  ',
}

describe('freshLedgerState', () => {
  it('기본 분류만 담은 빈 장부다. 분류 id는 넘긴 함수로 만든다', () => {
    const state = freshLedgerState(categoryId)
    expect(state).toMatchObject({ version: 1, transactions: [], recurringRules: [], allocations: [] })
    expect(state.categories.map((c) => c.id)).toEqual([
      ...Array.from({ length: 13 }, (_, i) => `expense-${i + 1}`),
      ...Array.from({ length: 4 }, (_, i) => `income-${i + 1}`),
    ])
    expect(state.categories[1]).toEqual({
      id: 'expense-2',
      type: 'expense',
      name: '외식',
      sortOrder: 1,
      excludeFromTotal: false,
    })
    expect(state.categories.filter((c) => c.excludeFromTotal).map((c) => c.id)).toEqual(['expense-12'])
    const other = freshLedgerState((type, index) => `${type}:${index}`)
    expect(other.categories.find((c) => c.name === '급여')?.id).toBe('income:0')
  })
})

describe('LedgerError', () => {
  const kindOf = (promise: Promise<unknown>) =>
    promise.then(
      () => 'resolved',
      (err: unknown) => (err instanceof LedgerError ? err.kind : 'other'),
    )

  it('없는 것은 not_found, 이미 있는 분류·이미 시작한 분배는 conflict, 나머지는 invalid', async () => {
    const ledger = createLedger(new MemoryStore())
    expect(await kindOf(ledger.updateCategory('nope', { name: '새 이름' }))).toBe('not_found')
    expect(await kindOf(ledger.deleteCategory('nope', null))).toBe('not_found')
    expect(await kindOf(ledger.endRule('nope', '2026-11-29'))).toBe('not_found')
    expect(await kindOf(ledger.createCategory({ type: 'expense', name: '외식' }))).toBe('conflict')
    await ledger.startAllocation('2026-11-29')
    expect(await kindOf(ledger.startAllocation('2026-11-29'))).toBe('conflict')
    expect(await kindOf(ledger.createTransaction({ ...lunch, amount: 0 }))).toBe('invalid')
    expect(await kindOf(ledger.deleteCategory('expense-2', null))).toBe('resolved')
    const error = new LedgerError('금액을 1원 이상 정수로 입력하세요.')
    expect(error).toBeInstanceOf(Error)
    expect(error.message).toBe('금액을 1원 이상 정수로 입력하세요.')
    expect(error.kind).toBe('invalid')
  })
})

describe('createLedger', () => {
  let store: MemoryStore
  let clock: number
  let ids: number
  const make = () =>
    createLedger(store, {
      now: () => new Date(clock++ * 1000),
      newId: () => `id-${++ids}`,
    })

  beforeEach(() => {
    store = new MemoryStore()
    clock = 1
    ids = 0
  })

  it('처음 열면 기본 분류를 채운다', async () => {
    const categories = await make().listCategories()
    expect(categories.filter((c) => c.type === 'expense').map((c) => c.name)).toContain('주거·관리비')
    expect(categories.find((c) => c.name === '저축')?.excludeFromTotal).toBe(true)
  })

  it('추가한 거래를 그 달 목록에서만 돌려주고, 글자는 다듬어 저장한다', async () => {
    const ledger = make()
    const tx = await ledger.createTransaction(lunch)
    expect(tx).toMatchObject({ id: 'id-1', paymentMethod: '신한카드', memo: null, deletedAt: null })
    expect(await ledger.listTransactions('2026-11')).toHaveLength(1)
    expect(await ledger.listTransactions('2026-10')).toHaveLength(0)
    // 다른 인스턴스(다른 탭)에서도 보인다
    expect(await make().listTransactions('2026-11')).toHaveLength(1)
  })

  it('수정하면 내용과 수정 시각이 바뀌고 작성 시각은 그대로다', async () => {
    const ledger = make()
    const tx = await ledger.createTransaction(lunch)
    const updated = await ledger.updateTransaction(tx.id, { ...lunch, amount: 15000, date: '2026-10-31' })
    expect(updated.amount).toBe(15000)
    expect(updated.createdAt).toBe(tx.createdAt)
    expect(updated.updatedAt > tx.updatedAt).toBe(true)
    expect(await ledger.listTransactions('2026-10')).toHaveLength(1)
    expect(await ledger.listTransactions('2026-11')).toHaveLength(0)
  })

  it('삭제하면 휴지통으로 가서 목록과 사용 횟수에서 빠진다', async () => {
    const ledger = make()
    const tx = await ledger.createTransaction(lunch)
    await ledger.deleteTransaction(tx.id)
    expect(await ledger.listTransactions('2026-11')).toHaveLength(0)
    expect(await ledger.categoryUsage()).toEqual({})
    await expect(ledger.updateTransaction(tx.id, lunch)).rejects.toThrow('이미 지워진')
  })

  it('없는 내역은 고치거나 지울 수 없다(not_found). 휴지통 내역은 고치면 invalid, 지우면 아무 일 없다', async () => {
    const ledger = make()
    const failure = (promise: Promise<unknown>) =>
      promise.then(
        () => 'resolved',
        (e: unknown) => (e instanceof LedgerError ? { message: e.message, kind: e.kind } : e),
      )
    const missing = { message: '없는 내역입니다.', kind: 'not_found' }
    expect(await failure(ledger.updateTransaction('nope', lunch))).toEqual(missing)
    expect(await failure(ledger.deleteTransaction('nope'))).toEqual(missing)

    const tx = await ledger.createTransaction(lunch)
    await ledger.deleteTransaction(tx.id)
    expect(await failure(ledger.updateTransaction(tx.id, lunch))).toEqual({
      message: '이미 지워진 내역입니다.',
      kind: 'invalid',
    })
    const before = store.state!.transactions.find((t) => t.id === tx.id)!.deletedAt
    expect(await failure(ledger.deleteTransaction(tx.id))).toBe('resolved')
    expect(store.state!.transactions.find((t) => t.id === tx.id)!.deletedAt).toBe(before)
  })

  it('계산한 예정 내역(rule:…)의 id는 예전처럼: 고치면 invalid, 지우면 아무 일 없다', async () => {
    const ledger = make()
    const virtualId = 'rule:id-9:2026-12-25'
    await expect(ledger.updateTransaction(virtualId, lunch)).rejects.toMatchObject({
      message: '이미 지워진 내역입니다.',
      kind: 'invalid',
    })
    await expect(ledger.deleteTransaction(virtualId)).resolves.toBeUndefined()
  })

  it('잘못된 입력은 저장하지 않는다', async () => {
    const ledger = make()
    await expect(ledger.createTransaction({ ...lunch, amount: 0 })).rejects.toThrow('금액')
    await expect(ledger.createTransaction({ ...lunch, amount: 10.5 })).rejects.toThrow('금액')
    await expect(ledger.createTransaction({ ...lunch, date: '2026-02-30' })).rejects.toThrow('날짜')
    // 수입 거래에 지출 분류
    await expect(ledger.createTransaction({ ...lunch, type: 'income' })).rejects.toThrow('분류')
    expect(await ledger.listTransactions('2026-11')).toHaveLength(0)
  })

  it('자주 쓴 분류와 최근 결제수단을 알려 준다', async () => {
    const ledger = make()
    await ledger.createTransaction(lunch)
    await ledger.createTransaction({ ...lunch, paymentMethod: '현금' })
    await ledger.createTransaction({ ...lunch, categoryId: 'expense-1', paymentMethod: null })
    expect(await ledger.categoryUsage()).toEqual({ 'expense-2': 2, 'expense-1': 1 })
    expect(await ledger.paymentMethods()).toEqual(['현금', '신한카드'])
  })

  it('분류를 추가하면 같은 유형 맨 뒤에 붙고 기록에 쓸 수 있다', async () => {
    const ledger = make()
    const coffee = await ledger.createCategory({ type: 'expense', name: '  커피 ' })
    expect(coffee).toMatchObject({
      id: 'id-1',
      type: 'expense',
      name: '커피',
      excludeFromTotal: false,
    })
    const expenses = (await ledger.listCategories()).filter((c) => c.type === 'expense')
    expect(expenses.at(-1)?.id).toBe('id-1')
    expect(coffee.sortOrder).toBe(Math.max(...expenses.slice(0, -1).map((c) => c.sortOrder)) + 1)
    await expect(
      ledger.createTransaction({ ...lunch, categoryId: coffee.id }),
    ).resolves.toMatchObject({ categoryId: 'id-1' })
  })

  it('분류 이름이 비었거나 길거나 겹치면 만들지 않는다', async () => {
    const ledger = make()
    await expect(ledger.createCategory({ type: 'expense', name: '   ' })).rejects.toThrow(
      '분류 이름을 입력하세요',
    )
    await expect(ledger.createCategory({ type: 'expense', name: '가'.repeat(21) })).rejects.toThrow(
      '20자',
    )
    await expect(ledger.createCategory({ type: 'expense', name: ' 외식 ' })).rejects.toThrow(
      '이미 있는 분류',
    )
    // 다른 유형에는 같은 이름을 쓸 수 있다 (기본 '기타'가 양쪽에 있음)
    await expect(ledger.createCategory({ type: 'income', name: '외식' })).resolves.toMatchObject({
      type: 'income',
    })
    await expect(
      ledger.createCategory({ type: 'expense', name: '가'.repeat(20) }),
    ).resolves.toBeTruthy()
  })

  it('수입 분류는 지출 합계 제외를 켤 수 없다', async () => {
    const ledger = make()
    const bonus = await ledger.createCategory({
      type: 'income',
      name: '상여',
      excludeFromTotal: true,
    })
    expect(bonus.excludeFromTotal).toBe(false)
    expect((await ledger.updateCategory(bonus.id, { excludeFromTotal: true })).excludeFromTotal).toBe(
      false,
    )
  })

  it('분류 이름을 바꿔도 그 분류의 내역은 그대로 남는다', async () => {
    const ledger = make()
    await ledger.createTransaction(lunch) // expense-2 외식
    const renamed = await ledger.updateCategory('expense-2', { name: '외식·배달' })
    expect(renamed.name).toBe('외식·배달')
    expect(await ledger.listTransactions('2026-11')).toHaveLength(1)
    expect((await ledger.listCategories()).find((c) => c.id === 'expense-2')).toMatchObject({
      name: '외식·배달',
    })
    // 자기 이름 그대로 저장하는 건 중복이 아니다
    await expect(ledger.updateCategory('expense-2', { name: '외식·배달' })).resolves.toBeTruthy()
    await expect(ledger.updateCategory('expense-1', { name: '외식·배달' })).rejects.toThrow(
      '이미 있는 분류',
    )
  })

  it('지출 합계 제외를 켜고 끌 수 있다', async () => {
    const ledger = make()
    expect((await ledger.updateCategory('expense-1', { excludeFromTotal: true })).excludeFromTotal).toBe(
      true,
    )
    expect(
      (await ledger.updateCategory('expense-1', { excludeFromTotal: false })).excludeFromTotal,
    ).toBe(false)
  })

  it('없는 분류는 고칠 수 없다', async () => {
    await expect(make().updateCategory('nope', { name: '새 이름' })).rejects.toThrow('없는 분류')
  })
})

describe('uuidV4', () => {
  it('UUID v4 형식이다', () => {
    expect(uuidV4()).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/)
  })
})

describe('반복', () => {
  const today = '2026-11-29'
  const salary: TransactionInput = {
    type: 'income',
    amount: 3_500_000,
    date: '2026-09-25',
    categoryId: 'income-1',
    paymentMethod: null,
    memo: '월급',
  }
  let store: MemoryStore
  let ids: number
  const make = () =>
    createLedger(store, { now: () => new Date('2026-11-29T01:00:00Z'), newId: () => `id-${++ids}` })

  beforeEach(() => {
    store = new MemoryStore()
    ids = 0
  })

  it('지난 날짜로 등록하면 첫 회차부터 오늘까지 채운다', async () => {
    const ledger = make()
    const rule = await ledger.createRecurringRule(
      { frequency: 'monthly', endMonth: null, transaction: salary },
      today,
    )
    expect(rule).toMatchObject({
      anchorDate: '2026-09-25',
      values: [{ from: '2026-09-25', amount: 3_500_000, memo: '월급' }],
    })
    const nov = await ledger.listMonthEntries('2026-11', today)
    expect(nov).toHaveLength(1)
    expect(nov[0]).toMatchObject({
      date: '2026-11-25',
      occurrenceDate: '2026-11-25',
      recurringRuleId: rule.id,
      planned: false,
    })
    expect(await ledger.listMonthEntries('2026-09', today)).toHaveLength(1)
    expect(await ledger.listMonthEntries('2026-08', today)).toHaveLength(0)
  })

  it('오늘 이후 회차는 저장하지 않고 예정으로 계산한다', async () => {
    const ledger = make()
    const rule = await ledger.createRecurringRule(
      { frequency: 'monthly', endMonth: '2027-01', transaction: salary },
      today,
    )
    expect(await ledger.listMonthEntries('2026-12', today)).toEqual([
      expect.objectContaining({ id: `rule:${rule.id}:2026-12-25`, planned: true, date: '2026-12-25' }),
    ])
    expect(await ledger.listMonthEntries('2027-02', today)).toEqual([])
    expect(store.state!.transactions).toHaveLength(3) // 9·10·11월만 저장
  })

  it('계속 항목은 먼 미래 달에도 예정이 보인다', async () => {
    const ledger = make()
    await ledger.createRecurringRule({ frequency: 'monthly', endMonth: null, transaction: salary }, today)
    expect(await ledger.listMonthEntries('2035-03', today)).toEqual([
      expect.objectContaining({ date: '2035-03-25', planned: true }),
    ])
  })

  it('오늘이 회차 날짜면 예정이 아니라 저장된 내역이다', async () => {
    const ledger = make()
    await ledger.createRecurringRule(
      { frequency: 'monthly', endMonth: null, transaction: { ...salary, date: '2026-11-29' } },
      today,
    )
    expect(await ledger.listMonthEntries('2026-11', today)).toEqual([
      expect.objectContaining({
        date: '2026-11-29',
        planned: false,
        id: expect.not.stringMatching(/^rule:/),
      }),
    ])
  })

  it('채우기를 여러 번, 여러 인스턴스에서 불러도 회차는 하나', async () => {
    const a = make()
    await a.createRecurringRule({ frequency: 'monthly', endMonth: null, transaction: salary }, today)
    const b = make()
    expect(await a.runRecurring('2026-12-26')).toBe(1)
    expect(await b.runRecurring('2026-12-26')).toBe(0)
    expect(await a.listMonthEntries('2026-12', '2026-12-26')).toHaveLength(1)
  })

  it('지운 회차는 다시 만들지 않는다', async () => {
    const ledger = make()
    await ledger.createRecurringRule({ frequency: 'monthly', endMonth: null, transaction: salary }, today)
    const [nov] = await ledger.listMonthEntries('2026-11', today)
    await ledger.deleteTransaction(nov.id)
    expect(await ledger.runRecurring(today)).toBe(0)
    expect(await ledger.listMonthEntries('2026-11', today)).toHaveLength(0)
  })

  it('매년 반복', async () => {
    const ledger = make()
    await ledger.createRecurringRule(
      {
        frequency: 'yearly',
        endMonth: '2028-06',
        transaction: { ...salary, type: 'expense', categoryId: 'expense-4', date: '2026-06-30', amount: 240_000 },
      },
      today,
    )
    expect(await ledger.listMonthEntries('2027-06', today)).toEqual([
      expect.objectContaining({ planned: true, date: '2027-06-30' }),
    ])
    expect(await ledger.listMonthEntries('2029-06', today)).toEqual([])
  })

  it('등록 검증', async () => {
    const ledger = make()
    await expect(
      ledger.createRecurringRule(
        { frequency: 'monthly', endMonth: null, transaction: { ...salary, date: '2025-11-28' } },
        today,
      ),
    ).rejects.toThrow('1년 전까지')
    await expect(
      ledger.createRecurringRule({ frequency: 'monthly', endMonth: '2026-08', transaction: salary }, today),
    ).rejects.toThrow('시작보다 이를 수 없어요')
    await expect(
      ledger.createRecurringRule({ frequency: 'yearly', endMonth: '2027-07', transaction: salary }, today),
    ).rejects.toThrow('연도로 고르세요')
    await expect(
      ledger.createRecurringRule(
        { frequency: 'monthly', endMonth: null, transaction: { ...salary, amount: 0 } },
        today,
      ),
    ).rejects.toThrow('금액')
    expect(await ledger.listRecurringRules()).toEqual([])
  })
})

describe('반복 회차 고치기·삭제', () => {
  const today = '2026-11-29'
  const salary: TransactionInput = {
    type: 'income',
    amount: 3_500_000,
    date: '2026-09-25',
    categoryId: 'income-1',
    paymentMethod: null,
    memo: '월급',
  }
  const { date: _date, ...content } = salary
  const c: RuleContent = content
  let ids: number
  let ledger: ReturnType<typeof createLedger>
  let rule: RecurringRule

  beforeEach(async () => {
    ids = 0
    ledger = createLedger(new MemoryStore(), {
      now: () => new Date('2026-11-29T01:00:00Z'),
      newId: () => `id-${++ids}`,
    })
    rule = await ledger.createRecurringRule(
      { frequency: 'monthly', endMonth: null, transaction: salary },
      today,
    )
  })

  const amountIn = async (month: string) => (await ledger.listMonthEntries(month, today))[0]?.amount

  it('이 내역만: 저장된 회차는 그것만 바뀐다', async () => {
    const s = await ledger.saveOccurrence(rule.id, '2026-10-25', {
      ...salary,
      date: '2026-10-24',
      amount: 4_000_000,
    })
    expect(s).toMatchObject({ date: '2026-10-24', occurrenceDate: '2026-10-25', amount: 4_000_000 })
    expect(await amountIn('2026-11')).toBe(3_500_000)
  })

  it('이 내역만: 예정 회차는 고친 값으로 저장되고 여전히 예정', async () => {
    await ledger.saveOccurrence(rule.id, '2027-01-25', { ...salary, date: '2027-02-01', amount: 4_000_000 })
    expect(await ledger.listMonthEntries('2027-01', today)).toEqual([])
    const feb = await ledger.listMonthEntries('2027-02', today)
    expect(feb).toHaveLength(2)
    expect(feb).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ date: '2027-02-01', amount: 4_000_000, planned: true }),
        expect.objectContaining({ date: '2027-02-25', amount: 3_500_000, planned: true }),
      ]),
    )
    expect(await ledger.runRecurring('2027-02-02')).toBe(1) // 12월만 새로 저장. 1월 회차는 이미 있음
  })

  it('이 내역만: 휴지통에 간 회차는 되살리지 않는다(같은 회차가 둘이 되지 않게)', async () => {
    const [nov] = await ledger.listMonthEntries('2026-11', today)
    await ledger.deleteTransaction(nov.id)
    const error = await ledger
      .saveOccurrence(rule.id, '2026-11-25', { ...salary, date: '2026-11-25', amount: 9 })
      .catch((e: unknown) => e)
    expect(error).toBeInstanceOf(LedgerError)
    expect(error).toMatchObject({ message: '이미 지워진 내역입니다.', kind: 'invalid' })
    expect(await ledger.listMonthEntries('2026-11', today)).toEqual([])
    expect(await ledger.runRecurring(today)).toBe(0)
  })

  it('이후 모두: 그 회차부터 저장·예정이 모두 바뀌고 이전은 그대로', async () => {
    await ledger.saveOccurrence(rule.id, '2026-11-25', { ...salary, date: '2026-11-21', amount: 1 })
    await ledger.updateFromOccurrence(rule.id, '2026-10-25', { ...c, amount: 3_800_000 })
    expect(await amountIn('2026-09')).toBe(3_500_000)
    expect(await amountIn('2026-10')).toBe(3_800_000)
    expect((await ledger.listMonthEntries('2026-11', today))[0]).toMatchObject({
      amount: 3_800_000,
      date: '2026-11-21',
    })
    expect(await amountIn('2027-05')).toBe(3_800_000)
  })

  it('이후 모두를 앞쪽에서 다시 하면 뒤쪽 이력은 덮인다', async () => {
    await ledger.updateFromOccurrence(rule.id, '2027-03-25', { ...c, amount: 3_800_000 })
    await ledger.updateFromOccurrence(rule.id, '2026-12-25', { ...c, amount: 3_600_000 })
    expect(await amountIn('2027-04')).toBe(3_600_000)
    expect((await ledger.listRecurringRules())[0].values.map((v) => v.from)).toEqual([
      '2026-09-25',
      '2026-12-25',
    ])
  })

  it('이후 모두를 첫 회차에서 하면 첫 이력을 바꾼다', async () => {
    await ledger.updateFromOccurrence(rule.id, '2026-09-25', { ...c, amount: 3_300_000 })
    const [r] = await ledger.listRecurringRules()
    expect(r.values).toEqual([expect.objectContaining({ from: '2026-09-25', amount: 3_300_000 })])
    expect(await amountIn('2026-09')).toBe(3_300_000)
  })

  it('삭제: 그 회차부터 끝내고 저장된 이후 내역은 휴지통으로', async () => {
    expect(await ledger.previewDeleteFrom(rule.id, '2026-10-25', today)).toEqual({
      first: false,
      endMonth: '2026-09',
      recordedCount: 2,
    })
    await ledger.deleteFromOccurrence(rule.id, '2026-10-25')
    expect(await ledger.listMonthEntries('2026-09', today)).toHaveLength(1)
    expect(await ledger.listMonthEntries('2026-10', today)).toHaveLength(0)
    expect(await ledger.listMonthEntries('2026-12', today)).toHaveLength(0)
    expect(await ledger.runRecurring('2027-05-01')).toBe(0)
  })

  it('삭제 안내의 기록된 내역 수에는 미리 고쳐 둔 예정 회차를 넣지 않는다', async () => {
    await ledger.saveOccurrence(rule.id, '2026-12-25', { ...salary, date: '2026-12-25', amount: 9 })
    expect((await ledger.previewDeleteFrom(rule.id, '2026-10-25', today)).recordedCount).toBe(2)
  })

  it('삭제: 예정 회차에서 지우면 그 전달로 끝난다', async () => {
    await ledger.updateFromOccurrence(rule.id, '2027-03-25', { ...c, amount: 9 })
    await ledger.deleteFromOccurrence(rule.id, '2027-02-25')
    const [r] = await ledger.listRecurringRules()
    expect(r.endMonth).toBe('2027-01')
    expect(r.values).toHaveLength(1)
    expect(await ledger.listMonthEntries('2027-01', today)).toHaveLength(1)
    expect(await ledger.listMonthEntries('2027-02', today)).toHaveLength(0)
  })

  it('삭제: 첫 회차면 반복 항목과 내역이 모두 없어진다', async () => {
    expect(await ledger.previewDeleteFrom(rule.id, '2026-09-25', today)).toEqual({
      first: true,
      endMonth: null,
      recordedCount: 3,
    })
    await ledger.deleteFromOccurrence(rule.id, '2026-09-25')
    expect(await ledger.listRecurringRules()).toEqual([])
    expect(await ledger.listMonthEntries('2026-11', today)).toHaveLength(0)
    expect(await ledger.listMonthEntries('2026-12', today)).toHaveLength(0)
  })

  it('회차가 아닌 날짜나 없는 반복 항목은 막는다', async () => {
    await expect(ledger.deleteFromOccurrence(rule.id, '2026-10-24')).rejects.toThrow('반복 회차가 아닙니다')
    await expect(ledger.saveOccurrence(rule.id, '2026-08-25', salary)).rejects.toThrow('반복 회차가 아닙니다')
    await expect(ledger.updateFromOccurrence('nope', '2026-10-25', c)).rejects.toThrow('없는 반복 항목')
  })

  it('반복 항목 고치기: 내용은 다음 회차부터, 종료만 바꾸면 미리 고친 회차는 그대로', async () => {
    await ledger.saveOccurrence(rule.id, '2027-01-25', { ...salary, date: '2027-01-25', amount: 9 })
    await ledger.updateRule(rule.id, { content: null, endMonth: '2027-06' }, today)
    expect(await amountIn('2027-01')).toBe(9)
    await ledger.updateRule(rule.id, { content: { ...c, amount: 3_700_000 }, endMonth: '2027-06' }, today)
    expect(await amountIn('2026-11')).toBe(3_500_000)
    expect(await amountIn('2026-12')).toBe(3_700_000)
    expect(await amountIn('2027-01')).toBe(3_700_000)
    expect(await ledger.listMonthEntries('2027-07', today)).toEqual([])
  })

  it('반복 항목 고치기: 종료는 다음 회차 달보다 이를 수 없고, 앞당기면 범위 밖 미리 고친 회차는 휴지통', async () => {
    await expect(ledger.updateRule(rule.id, { content: null, endMonth: '2026-11' }, today)).rejects.toThrow(
      '다음 회차가 있는 달보다',
    )
    await ledger.saveOccurrence(rule.id, '2027-03-25', { ...salary, date: '2027-03-25', amount: 9 })
    await ledger.updateRule(rule.id, { content: null, endMonth: '2027-01' }, today)
    expect(await ledger.listMonthEntries('2027-03', today)).toEqual([])
  })

  it('반복 끝내기와 목록에서 지우기', async () => {
    await expect(ledger.removeRule(rule.id, today)).rejects.toThrow('반복 끝내기로')
    await ledger.endRule(rule.id, today)
    expect(await ledger.listMonthEntries('2026-11', today)).toHaveLength(1)
    expect(await ledger.listMonthEntries('2026-12', today)).toHaveLength(0)
    await expect(ledger.endRule(rule.id, today)).rejects.toThrow('이미 끝난 반복')
    await expect(ledger.updateRule(rule.id, { content: null, endMonth: null }, today)).rejects.toThrow(
      '이미 끝난 반복',
    )
    await ledger.removeRule(rule.id, today)
    expect(await ledger.listRecurringRules()).toEqual([])
    expect((await ledger.listMonthEntries('2026-11', today))[0].recurringRuleId).toBe(rule.id)
  })

  it('반복 항목 고치기·끝내기는 날짜를 앞당겨 이미 기록된 회차를 건드리지 않는다', async () => {
    // 12월 월급이 일찍 들어와 11월 28일로 옮겨 둔 경우
    await ledger.saveOccurrence(rule.id, '2026-12-25', { ...salary, date: '2026-11-28' })
    await ledger.updateRule(rule.id, { content: { ...c, amount: 3_700_000 }, endMonth: null }, today)
    const amounts = async () =>
      (await ledger.listMonthEntries('2026-11', today)).map((e) => `${e.date}:${e.amount}`).sort()
    expect(await amounts()).toEqual(['2026-11-25:3500000', '2026-11-28:3500000'])
    await ledger.endRule(rule.id, today)
    expect(await amounts()).toEqual(['2026-11-25:3500000', '2026-11-28:3500000'])
    // 반복이 끝난 뒤에도 그 내역은 '이 내역만'으로 고칠 수 있다
    await expect(
      ledger.saveOccurrence(rule.id, '2026-12-25', { ...salary, date: '2026-11-28', amount: 3_600_000 }),
    ).resolves.toMatchObject({ amount: 3_600_000 })
  })

  it('종료를 앞당겼다가 다시 늘려도 미리 고쳐 둔 회차 자리가 비지 않는다', async () => {
    await ledger.saveOccurrence(rule.id, '2027-05-25', { ...salary, date: '2027-05-25', amount: 9 })
    await ledger.updateRule(rule.id, { content: null, endMonth: '2027-03' }, today)
    await ledger.updateRule(rule.id, { content: null, endMonth: null }, today)
    expect(await ledger.listMonthEntries('2027-05', today)).toEqual([
      expect.objectContaining({ date: '2027-05-25', amount: 3_500_000, planned: true }),
    ])
    expect(await ledger.runRecurring('2027-05-26')).toBe(6) // 12·1·2·3·4·5월
    expect(await ledger.listMonthEntries('2027-05', '2027-05-26')).toHaveLength(1)
  })

  it('예정 회차에서 지운 뒤 종료를 늘려도 자리가 비지 않는다', async () => {
    await ledger.saveOccurrence(rule.id, '2027-04-25', { ...salary, date: '2027-04-25', amount: 9 })
    await ledger.deleteFromOccurrence(rule.id, '2027-03-25')
    await ledger.updateRule(rule.id, { content: null, endMonth: null }, today)
    expect(await ledger.listMonthEntries('2027-03', today)).toHaveLength(1)
    expect(await ledger.listMonthEntries('2027-04', today)).toHaveLength(1)
  })

  it('시작 전인 반복을 끝내면 반복 항목이 통째로 없어진다', async () => {
    const future = await ledger.createRecurringRule(
      { frequency: 'monthly', endMonth: null, transaction: { ...salary, date: '2027-01-10' } },
      today,
    )
    await ledger.endRule(future.id, today)
    expect((await ledger.listRecurringRules()).map((r) => r.id)).toEqual([rule.id])
  })
})

describe('예정 내역', () => {
  const today = '2026-11-29'
  const salary: TransactionInput = {
    type: 'income',
    amount: 3_500_000,
    date: '2026-09-25',
    categoryId: 'income-1',
    paymentMethod: null,
    memo: '월급',
  }

  it('계산한 예정 내역과 저장된 내역을 구분한다', async () => {
    const ledger = createLedger(new MemoryStore())
    await ledger.createRecurringRule({ frequency: 'monthly', endMonth: null, transaction: salary }, today)
    const [stored] = await ledger.listMonthEntries('2026-11', today)
    const [planned] = await ledger.listMonthEntries('2026-12', today)
    expect(isVirtualEntry(stored)).toBe(false)
    expect(isVirtualEntry(planned)).toBe(true)
  })

})

describe('분류 삭제', () => {
  let store: MemoryStore
  let ledger: ReturnType<typeof createLedger>
  let ids: number
  const lunchInput: TransactionInput = {
    type: 'expense',
    amount: 12000,
    date: '2026-11-28',
    categoryId: 'expense-2',
    paymentMethod: null,
    memo: null,
  }
  const { date: _date, ...content } = lunchInput

  beforeEach(() => {
    store = new MemoryStore()
    ids = 0
    let clock = 1
    ledger = createLedger(store, {
      now: () => new Date(clock++ * 1000),
      newId: () => `id-${++ids}`,
    })
  })

  it('내역이 없는 분류는 바로 지운다', async () => {
    await ledger.deleteCategory('expense-10', null) // 교육
    expect((await ledger.listCategories()).some((c) => c.id === 'expense-10')).toBe(false)
  })

  it('내역·휴지통·반복 이력을 모두 옮기고 지운다', async () => {
    const kept = await ledger.createTransaction(lunchInput)
    const trashed = await ledger.createTransaction(lunchInput)
    await ledger.deleteTransaction(trashed.id)
    const rule = await ledger.createRecurringRule(
      { frequency: 'monthly', endMonth: null, transaction: { ...lunchInput, date: '2026-10-28' } },
      '2026-11-29',
    )
    await ledger.updateFromOccurrence(rule.id, '2026-12-28', { ...content, categoryId: 'expense-1' })
    expect(await ledger.categoryReferences('expense-2')).toEqual({ transactions: 3, rules: 1 })
    await expect(ledger.deleteCategory('expense-2', null)).rejects.toThrow('옮길 분류를 고르세요')
    await expect(ledger.deleteCategory('expense-2', 'income-1')).rejects.toThrow('같은 유형의 다른 분류')
    await expect(ledger.deleteCategory('expense-2', 'expense-2')).rejects.toThrow('같은 유형의 다른 분류')
    await ledger.deleteCategory('expense-2', 'expense-13') // 기타
    const raw = store.state!
    expect(raw.transactions.every((t) => t.categoryId !== 'expense-2')).toBe(true)
    expect(raw.recurringRules[0].values.map((v) => v.categoryId)).toEqual(['expense-13', 'expense-1'])
    expect(raw.transactions.find((t) => t.id === kept.id)?.updatedAt).toBe(kept.updatedAt)
  })

  it('유형마다 마지막 분류는 못 지운다', async () => {
    for (const id of ['income-2', 'income-3', 'income-4']) await ledger.deleteCategory(id, null)
    await expect(ledger.deleteCategory('income-1', null)).rejects.toThrow(
      /^분류가 하나는 있어야 해요\.$/,
    )
  })

  it('지운 분류 이름은 다시 만들 수 있다', async () => {
    await ledger.deleteCategory('expense-10', null)
    await expect(ledger.createCategory({ type: 'expense', name: '교육' })).resolves.toBeTruthy()
  })

  it('없는 분류는 지울 수 없다', async () => {
    await expect(ledger.deleteCategory('nope', null)).rejects.toThrow('없는 분류')
  })
})

describe('분배', () => {
  const today = '2026-11-29'
  let store: MemoryStore
  let ids: number
  const make = () =>
    createLedger(store, { now: () => new Date('2026-11-29T01:00:00Z'), newId: () => `id-${++ids}` })
  const plain = (a: { groups: AllocationGroup[] }): AllocationGroupInput[] =>
    a.groups.map(({ id, name, amount, categoryIds }) => ({ id, name, amount, categoryIds }))

  beforeEach(() => {
    store = new MemoryStore()
    ids = 0
  })

  it('시작하면 기본 항목·분류·묶음을 만든다', async () => {
    const ledger = make()
    const started = await ledger.startAllocation(today)
    expect(started.from).toBe('2026-11')
    expect(started.groups.map((g) => g.name)).toEqual(['생활비', '고정비', '저축', '투자', '용돈'])
    expect(started.groups.every((g) => g.amount === 0)).toBe(true)
    const expenses = (await ledger.listCategories()).filter((c) => c.type === 'expense')
    const byName = (name: string) => expenses.find((c) => c.name === name)
    expect(byName('투자')).toMatchObject({ excludeFromTotal: true })
    expect(byName('비상금')).toBeUndefined()
    expect(byName('용돈')).toMatchObject({ excludeFromTotal: false })
    const group = (name: string) => started.groups.find((g) => g.name === name)!
    expect(group('생활비').categoryIds).toContain('expense-1')
    expect(group('고정비').categoryIds).toEqual(['expense-5', 'expense-6'])
    expect(group('저축').categoryIds).toEqual(['expense-12'])
    expect(group('투자').categoryIds).toEqual([byName('투자')!.id])
    expect(await ledger.allocationFor('2026-11')).toEqual({ allocation: started, started: true })
  })

  it('시작할 때 이름 바뀐 기본 분류는 건너뛰고 있는 분류는 다시 만들지 않는다', async () => {
    const ledger = make()
    await ledger.updateCategory('expense-1', { name: '장보기' })
    const pocket = await ledger.createCategory({ type: 'expense', name: '용돈' })
    const started = await ledger.startAllocation(today)
    expect(started.groups.find((g) => g.name === '생활비')!.categoryIds).not.toContain('expense-1')
    const pockets = (await ledger.listCategories()).filter((c) => c.type === 'expense' && c.name === '용돈')
    expect(pockets).toHaveLength(1)
    expect(started.groups.find((g) => g.name === '용돈')!.categoryIds).toEqual([pocket.id])
  })

  it('두 번 시작은 거부한다', async () => {
    const ledger = make()
    await ledger.startAllocation(today)
    await expect(ledger.startAllocation(today)).rejects.toThrow('이미 분배를 시작했어요')
  })

  it('같은 달 다시 저장하면 덮어쓰고, 다음 달 저장은 지난달을 남긴다', async () => {
    const ledger = make()
    const started = await ledger.startAllocation(today)
    const november = plain(started).map((g) => (g.name === '생활비' ? { ...g, amount: 1_000_000 } : g))
    await ledger.saveAllocation(november, today)
    await ledger.saveAllocation(
      november.map((g) => (g.name === '저축' ? { ...g, amount: 500_000 } : g)),
      today,
    )
    expect(store.state!.allocations).toHaveLength(1)
    const saved = (await ledger.allocationFor('2026-11')).allocation!
    expect(saved.groups.find((g) => g.name === '저축')!.amount).toBe(500_000)

    // 12월: 통신을 고정비에서 생활비로 옮긴다
    const december = plain(saved).map((g) =>
      g.name === '생활비'
        ? { ...g, categoryIds: [...g.categoryIds, 'expense-6'] }
        : g.name === '고정비'
          ? { ...g, categoryIds: ['expense-5'] }
          : g,
    )
    await ledger.saveAllocation(december, '2026-12-03')
    expect((await ledger.allocationFor('2026-11')).allocation).toEqual(saved)
    const dec = (await ledger.allocationFor('2026-12')).allocation!
    expect(dec.from).toBe('2026-12')
    expect(dec.groups.find((g) => g.name === '고정비')!.categoryIds).toEqual(['expense-5'])
    expect((await ledger.allocationFor('2027-03')).allocation).toEqual(dec)
  })

  it('시작 전 달은 분배가 없다', async () => {
    const ledger = make()
    expect(await ledger.allocationFor('2026-11')).toEqual({ allocation: null, started: false })
    await ledger.startAllocation(today)
    expect(await ledger.allocationFor('2026-10')).toEqual({ allocation: null, started: true })
  })

  it('새 항목은 id를 받고, 기존 항목은 id를 유지한다', async () => {
    const ledger = make()
    const started = await ledger.startAllocation(today)
    const saved = await ledger.saveAllocation(
      [...plain(started), { id: null, name: '여행', amount: 300_000, categoryIds: [] }],
      today,
    )
    const n = started.groups.length
    expect(saved.groups.slice(0, n).map((g) => g.id)).toEqual(started.groups.map((g) => g.id))
    expect(saved.groups[n]).toMatchObject({ name: '여행', amount: 300_000 })
    expect(saved.groups[n].id).toEqual(expect.any(String))
    expect(started.groups.map((g) => g.id)).not.toContain(saved.groups[n].id)
  })

  it('잘못된 분배는 저장하지 않는다', async () => {
    const ledger = make()
    const groups = plain(await ledger.startAllocation(today))
    const save = (next: AllocationGroupInput[]) => ledger.saveAllocation(next, today)
    const first = groups[0]
    await expect(save([{ ...first, name: '  ' }, ...groups.slice(1)])).rejects.toThrow('항목 이름을 입력하세요')
    await expect(save([{ ...first, name: '가'.repeat(21) }, ...groups.slice(1)])).rejects.toThrow('20자까지')
    await expect(save([{ ...first, name: ' 저축 ' }, ...groups.slice(1)])).rejects.toThrow('같은 이름의 항목')
    await expect(save([{ ...first, amount: -1 }, ...groups.slice(1)])).rejects.toThrow('계획 금액을 확인하세요')
    await expect(save([{ ...first, amount: 1.5 }, ...groups.slice(1)])).rejects.toThrow('계획 금액을 확인하세요')
    await expect(
      save([{ ...first, categoryIds: [...first.categoryIds, 'income-1'] }, ...groups.slice(1)]),
    ).rejects.toThrow('지출 분류만 묶을 수 있어요')
    await expect(
      save([{ ...first, categoryIds: [...first.categoryIds, 'nope'] }, ...groups.slice(1)]),
    ).rejects.toThrow('지출 분류만 묶을 수 있어요')
    await expect(
      save([{ ...first, categoryIds: [...first.categoryIds, 'expense-12'] }, ...groups.slice(1)]),
    ).rejects.toThrow('분류 하나는 항목 하나에만')
  })

  it('분류를 지우면 모든 달 분배에서 빠진다', async () => {
    const ledger = make()
    const started = await ledger.startAllocation(today)
    await ledger.saveAllocation(plain(started), '2026-12-03')
    await ledger.createTransaction({
      type: 'expense',
      amount: 9000,
      date: '2026-11-20',
      categoryId: 'expense-2',
      paymentMethod: null,
      memo: null,
    })
    await ledger.deleteCategory('expense-2', 'expense-13') // 외식 → 기타
    for (const month of ['2026-11', '2026-12']) {
      const { allocation } = await ledger.allocationFor(month)
      expect(allocation!.groups.flatMap((g) => g.categoryIds)).not.toContain('expense-2')
    }
  })
})
