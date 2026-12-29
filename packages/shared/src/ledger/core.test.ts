import { beforeEach, describe, expect, it } from 'vitest'
import {
  LedgerError,
  createLedger,
  freshLedgerState,
  isVirtualEntry,
  uuidV4,
  type LedgerStore,
} from './core.js'
import { summarize } from './ledger.js'
import type {
  AllocationLine,
  Category,
  CategoryPatch,
  DraftQuery,
  LedgerState,
  Person,
  RecurringRule,
  RuleContent,
  RuleValues,
  Transaction,
  TransactionInput,
} from './types.js'
import type { Owner } from './owner.js'

// 화면 저장소(apps/web/src/data/localLedger.ts)와 같은 기본 분류 id. 아래 테스트가 'expense-2' 같은 id를 쓴다
const categoryId = (type: 'income' | 'expense', index: number) => `${type}-${index + 1}`

const copy = <T>(value: T): T => JSON.parse(JSON.stringify(value)) as T

/** 테스트 장부의 사람 */
const PEOPLE: Person[] = [
  { id: 'jinwoo', name: '진우', sortOrder: 0, hiddenMonth: null },
  { id: 'iseo', name: '이서', sortOrder: 1, hiddenMonth: null },
]

/** 메모리 저장소. 읽고 쓸 때 복사해서, 저장하지 않은 변경이 새어 나가지 않게 한다 */
class MemoryStore implements LedgerStore {
  state: LedgerState | null = null
  constructor(private readonly makeCategoryId = categoryId) {}
  async load() {
    this.state ??= { ...freshLedgerState(this.makeCategoryId), people: copy(PEOPLE) }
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
      icon: null,
      color: null,
      monthlyLimit: null,
    })
    // 기본 분류도 아이콘·색은 비워 둔다(null = 이름표로 정한 기본 모양)
    expect(state.categories.every((c) => c.icon === null && c.color === null)).toBe(true)
    // 한도도 없다
    expect(state.categories.every((c) => c.monthlyLimit === null)).toBe(true)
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
    await expect(ledger.createTransaction({ ...lunch, type: 'income' })).rejects.toThrow('카테고리')
    expect(await ledger.listTransactions('2026-11')).toHaveLength(0)
  })

  describe('화면이 id를 정해 만들기(오프라인 입력 다시 보내기)', () => {
    const clientId = '0b5e7a52-3c1d-4f6e-9a8b-7c6d5e4f3a21'

    it('넘긴 id로 만든다', async () => {
      const tx = await make().createTransaction(lunch, clientId)
      expect(tx).toMatchObject({ id: clientId, amount: 12000, paymentMethod: '신한카드' })
      expect(store.state!.transactions.map((t) => t.id)).toEqual([clientId])
    })

    it('같은 id로 다시 보내면 아무것도 바꾸지 않고 처음 내역을 그대로 돌려준다(내용이 달라도)', async () => {
      const ledger = make()
      const first = await ledger.createTransaction(lunch, clientId)
      const saved = JSON.stringify(store.state)
      const again = await ledger.createTransaction({ ...lunch, amount: 99000 }, clientId)
      expect(again).toEqual(first)
      expect(JSON.stringify(store.state)).toBe(saved)
      // 그 사이 분류가 지워져 지금은 틀린 입력이어도, 이미 만든 내역이면 그대로 돌려준다
      expect(await ledger.createTransaction({ ...lunch, categoryId: 'nope' }, clientId)).toEqual(first)
    })

    it('휴지통에 간 내역의 id여도 되살리지 않고 그 내역을 그대로 돌려준다', async () => {
      const ledger = make()
      await ledger.createTransaction(lunch, clientId)
      await ledger.deleteTransaction(clientId)
      const trashed = store.state!.transactions[0]
      expect(trashed.deletedAt).not.toBeNull()
      expect(await ledger.createTransaction(lunch, clientId)).toEqual(trashed)
      expect(store.state!.transactions).toEqual([trashed])
      expect(await ledger.listTransactions('2026-11')).toEqual([])
    })

    it('대문자로 보내도 같은 id로 본다(DB uuid는 소문자로 돌려준다)', async () => {
      const ledger = make()
      const first = await ledger.createTransaction(lunch, clientId.toUpperCase())
      expect(first.id).toBe(clientId)
      expect(await ledger.createTransaction(lunch, clientId)).toEqual(first)
      expect(store.state!.transactions).toHaveLength(1)
    })

    it('id 모양이 틀리면 invalid 내역 id를 확인하세요, 아무것도 만들지 않는다', async () => {
      const ledger = make()
      for (const bad of ['', 'nope', 'id-1', `${clientId}x`, 'rule:id-9:2026-12-25']) {
        await expect(ledger.createTransaction(lunch, bad)).rejects.toMatchObject({
          message: '내역 id를 확인하세요.',
          kind: 'invalid',
        })
      }
      expect(store.state?.transactions ?? []).toEqual([])
    })

    it('id를 넘기지 않으면 예전처럼 장부가 새 id를 정한다', async () => {
      const ledger = make()
      const a = await ledger.createTransaction(lunch)
      const b = await ledger.createTransaction(lunch)
      expect([a.id, b.id]).toEqual(['id-1', 'id-2'])
    })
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
      icon: null,
      color: null,
      monthlyLimit: null,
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
      '카테고리 이름을 입력하세요',
    )
    await expect(ledger.createCategory({ type: 'expense', name: '가'.repeat(21) })).rejects.toThrow(
      '20자',
    )
    await expect(ledger.createCategory({ type: 'expense', name: ' 외식 ' })).rejects.toThrow(
      '이미 있는 카테고리',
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
      '이미 있는 카테고리',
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
    await expect(make().updateCategory('nope', { name: '새 이름' })).rejects.toThrow('없는 카테고리')
  })

  it('아이콘·색을 따로 고르고, null로 기본 모양으로 되돌린다. 다른 칸은 그대로', async () => {
    const ledger = make()
    const iconOnly = await ledger.updateCategory('expense-1', { icon: '비' })
    expect(iconOnly).toMatchObject({ name: '식비', excludeFromTotal: false, icon: '비', color: null })
    const both = await ledger.updateCategory('expense-1', { color: 'red' })
    expect(both).toMatchObject({ icon: '비', color: 'red' })
    expect((await ledger.listCategories()).find((c) => c.id === 'expense-1')).toMatchObject({
      icon: '비',
      color: 'red',
    })
    // 이름을 바꿔도 고른 모양은 그대로
    expect(await ledger.updateCategory('expense-1', { name: '식료품' })).toMatchObject({
      icon: '비',
      color: 'red',
    })
    expect(await ledger.updateCategory('expense-1', { icon: null })).toMatchObject({
      icon: null,
      color: 'red',
    })
    expect(await ledger.updateCategory('expense-1', { icon: null, color: null })).toMatchObject({
      name: '식료품',
      icon: null,
      color: null,
    })
  })

  it('목록 밖의 아이콘·색은 저장하지 않는다(invalid)', async () => {
    const ledger = make()
    const before = copy(store.state ?? (await store.load()))
    for (const [patch, message] of [
      [{ icon: '밥' }, '표시 글자를 이름에서 고르세요.'],
      [{ icon: '' }, '표시 글자를 이름에서 고르세요.'],
      [{ icon: '🍽' }, '표시 글자를 이름에서 고르세요.'],
      [{ color: 'crimson' }, '색을 목록에서 고르세요.'],
      [{ color: '#ff0000' }, '색을 목록에서 고르세요.'],
      // 하나라도 틀리면 아무것도 바꾸지 않는다
      [{ name: '식료품', icon: '료', color: 'Red' }, '색을 목록에서 고르세요.'],
    ] as const) {
      const error = await ledger
        .updateCategory('expense-1', patch as CategoryPatch)
        .catch((e: unknown) => e)
      expect(error, message).toBeInstanceOf(LedgerError)
      expect(error, message).toMatchObject({ kind: 'invalid', message })
    }
    expect(store.state).toEqual(before)
  })

  it('지출 분류에 월 한도를 두고, null로 지운다. 다른 칸은 그대로', async () => {
    const ledger = make()
    expect(await ledger.updateCategory('expense-2', { monthlyLimit: 300_000 })).toMatchObject({
      name: '외식',
      excludeFromTotal: false,
      icon: null,
      monthlyLimit: 300_000,
    })
    expect((await ledger.listCategories()).find((c) => c.id === 'expense-2')?.monthlyLimit).toBe(300_000)
    // 이름·합계 제외를 함께 고쳐도, 한도를 보내지 않으면 한도는 그대로
    expect(
      await ledger.updateCategory('expense-2', { name: '배달', excludeFromTotal: true }),
    ).toMatchObject({ name: '배달', excludeFromTotal: true, monthlyLimit: 300_000 })
    // 합계 제외 분류(저축 등)도 지출 분류라 한도를 둘 수 있다
    expect(await ledger.updateCategory('expense-12', { monthlyLimit: 1 })).toMatchObject({
      monthlyLimit: 1,
    })
    expect(
      await ledger.updateCategory('expense-12', { monthlyLimit: 2_147_483_647 }),
    ).toMatchObject({ monthlyLimit: 2_147_483_647 })
    expect(await ledger.updateCategory('expense-2', { monthlyLimit: null })).toMatchObject({
      name: '배달',
      monthlyLimit: null,
    })
    // 수입 분류도 한도를 지우는 것(null)은 된다
    expect(await ledger.updateCategory('income-1', { monthlyLimit: null })).toMatchObject({
      monthlyLimit: null,
    })
  })

  it('잘못된 한도와 수입 분류의 한도는 저장하지 않는다(invalid)', async () => {
    const ledger = make()
    const before = copy(store.state ?? (await store.load()))
    for (const [id, patch, message] of [
      ['expense-2', { monthlyLimit: 0 }, '한도는 1원 이상 정수로 입력하세요.'],
      ['expense-2', { monthlyLimit: -1 }, '한도는 1원 이상 정수로 입력하세요.'],
      ['expense-2', { monthlyLimit: 1.5 }, '한도는 1원 이상 정수로 입력하세요.'],
      ['expense-2', { monthlyLimit: 2_147_483_648 }, '한도는 1원 이상 정수로 입력하세요.'],
      ['expense-2', { monthlyLimit: Number.NaN }, '한도는 1원 이상 정수로 입력하세요.'],
      ['expense-2', { monthlyLimit: '300000' }, '한도는 1원 이상 정수로 입력하세요.'],
      ['income-1', { monthlyLimit: 300_000 }, '수입 카테고리에는 한도를 둘 수 없어요.'],
      // 하나라도 틀리면 아무것도 바꾸지 않는다
      ['expense-2', { name: '배달', monthlyLimit: 0 }, '한도는 1원 이상 정수로 입력하세요.'],
    ] as const) {
      const error = await ledger
        .updateCategory(id, patch as unknown as CategoryPatch)
        .catch((e: unknown) => e)
      expect(error, message).toBeInstanceOf(LedgerError)
      expect(error, message).toMatchObject({ kind: 'invalid', message })
    }
    expect(store.state).toEqual(before)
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
    await expect(ledger.deleteFromOccurrence(rule.id, '2026-10-24')).rejects.toThrow('자동 기록 회차가 아닙니다')
    await expect(ledger.saveOccurrence(rule.id, '2026-08-25', salary)).rejects.toThrow('자동 기록 회차가 아닙니다')
    await expect(ledger.updateFromOccurrence('nope', '2026-10-25', c)).rejects.toThrow('없는 자동 기록')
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
    await expect(ledger.removeRule(rule.id, today)).rejects.toThrow('자동 기록 끝내기로')
    await ledger.endRule(rule.id, today)
    expect(await ledger.listMonthEntries('2026-11', today)).toHaveLength(1)
    expect(await ledger.listMonthEntries('2026-12', today)).toHaveLength(0)
    await expect(ledger.endRule(rule.id, today)).rejects.toThrow('이미 끝난 자동 기록')
    await expect(ledger.updateRule(rule.id, { content: null, endMonth: null }, today)).rejects.toThrow(
      '이미 끝난 자동 기록',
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

  it('반복 항목을 지운 뒤 남은 미래 날짜 내역도 다른 내역처럼 날짜가 오기 전에는 예정이다', async () => {
    // 11월 회차를 '이 내역만'으로 12월 20일로 옮겨 둔 뒤 반복을 끝내고 목록에서 지운 경우
    await ledger.saveOccurrence(rule.id, '2026-11-25', { ...salary, date: '2026-12-20' })
    await ledger.endRule(rule.id, today)
    await ledger.removeRule(rule.id, today)
    expect(await ledger.listMonthEntries('2026-12', today)).toEqual([
      expect.objectContaining({ date: '2026-12-20', recurringRuleId: rule.id, planned: true }),
    ])
    expect(await ledger.listMonthEntries('2026-12', '2026-12-20')).toEqual([
      expect.objectContaining({ date: '2026-12-20', planned: false }),
    ])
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

describe('이미 적은 내역의 반복 켜고 끄기', () => {
  const today = '2026-11-29'
  const salary: TransactionInput = {
    type: 'income',
    amount: 3_500_000,
    date: '2026-09-25',
    categoryId: 'income-1',
    paymentMethod: null,
    memo: '월급',
  }
  let ids: number
  let ledger: ReturnType<typeof createLedger>

  beforeEach(() => {
    ids = 0
    ledger = createLedger(new MemoryStore(), {
      now: () => new Date('2026-11-29T01:00:00Z'),
      newId: () => `id-${++ids}`,
    })
  })

  const monthly = (transaction: TransactionInput, endMonth: string | null = null) => ({
    frequency: 'monthly' as const,
    endMonth,
    transaction,
  })
  const datesOf = async (month: string) =>
    (await ledger.listMonthEntries(month, today)).map((e) => `${e.date}:${e.planned}`).sort()

  describe('makeRecurring', () => {
    it('지난 날짜의 일반 내역이 첫 회차가 되고 오늘까지 회차를 채운다', async () => {
      const tx = await ledger.createTransaction(salary)
      const rule = await ledger.makeRecurring(tx.id, monthly({ ...salary, amount: 3_600_000 }), today)
      expect(rule).toMatchObject({ frequency: 'monthly', anchorDate: '2026-09-25', endMonth: null })
      const sep = await ledger.listMonthEntries('2026-09', today)
      expect(sep).toEqual([
        expect.objectContaining({
          id: tx.id,
          amount: 3_600_000,
          recurringRuleId: rule.id,
          occurrenceDate: '2026-09-25',
          createdAt: tx.createdAt,
        }),
      ])
      expect(await datesOf('2026-10')).toEqual(['2026-10-25:false'])
      expect(await datesOf('2026-11')).toEqual(['2026-11-25:false'])
      expect(await datesOf('2026-12')).toEqual(['2026-12-25:true'])
      // 다시 채워도 같은 회차가 둘이 되지 않는다
      expect(await ledger.runRecurring(today)).toBe(0)
    })

    it('미래 날짜의 일반 내역은 예정 회차가 된다', async () => {
      const tx = await ledger.createTransaction({ ...salary, date: '2026-12-25' })
      await ledger.makeRecurring(tx.id, monthly({ ...salary, date: '2026-12-25' }, '2027-01'), today)
      expect(await datesOf('2026-12')).toEqual(['2026-12-25:true'])
      expect(await datesOf('2027-01')).toEqual(['2027-01-25:true'])
      expect(await datesOf('2027-02')).toEqual([])
      expect(await ledger.runRecurring('2026-12-25')).toBe(0)
    })

    it('지금 있는 반복의 회차는 다시 반복으로 바꿀 수 없다', async () => {
      const rule = await ledger.createRecurringRule(monthly(salary), today)
      const [occ] = await ledger.listMonthEntries('2026-09', today)
      expect(occ.recurringRuleId).toBe(rule.id)
      await expect(ledger.makeRecurring(occ.id, monthly(salary), today)).rejects.toThrow(
        '이미 자동 기록 내역이에요.',
      )
    })

    it('반복 항목이 지워져 연결만 남은 내역은 일반 내역처럼 반복으로 바꾼다', async () => {
      const old = await ledger.createRecurringRule(monthly(salary, '2026-09'), today)
      await ledger.removeRule(old.id, today)
      const [occ] = await ledger.listMonthEntries('2026-09', today)
      const rule = await ledger.makeRecurring(occ.id, monthly(salary), today)
      expect((await ledger.listMonthEntries('2026-09', today))[0]).toMatchObject({
        id: occ.id,
        recurringRuleId: rule.id,
      })
      expect(await datesOf('2026-10')).toEqual(['2026-10-25:false'])
    })

    it('없는 내역·지운 내역·잘못된 입력은 거절하고 내역은 그대로 둔다', async () => {
      await expect(ledger.makeRecurring('nope', monthly(salary), today)).rejects.toMatchObject({
        kind: 'not_found',
      })
      const gone = await ledger.createTransaction(salary)
      await ledger.deleteTransaction(gone.id)
      await expect(ledger.makeRecurring(gone.id, monthly(salary), today)).rejects.toThrow(
        '이미 지워진 내역입니다.',
      )
      const old = await ledger.createTransaction({ ...salary, date: '2025-10-01' })
      await expect(
        ledger.makeRecurring(old.id, monthly({ ...salary, date: '2025-10-01' }), today),
      ).rejects.toBeInstanceOf(LedgerError)
      await expect(
        ledger.makeRecurring(old.id, monthly({ ...salary, date: '2026-09-25' }, '2026-08'), today),
      ).rejects.toBeInstanceOf(LedgerError)
      expect(await ledger.listRecurringRules()).toEqual([])
      expect((await ledger.listMonthEntries('2025-10', today))[0]).toMatchObject({
        id: old.id,
        recurringRuleId: null,
      })
    })
  })

  describe('endRuleAfter', () => {
    let ruleId: string
    beforeEach(async () => {
      ruleId = (await ledger.createRecurringRule(monthly(salary), today)).id
    })

    it('지난 회차에서 끄면 기록된 내역은 남고 앞으로의 예정만 없어진다', async () => {
      await ledger.endRuleAfter(ruleId, '2026-10-25', today)
      expect(await datesOf('2026-10')).toEqual(['2026-10-25:false'])
      expect(await datesOf('2026-11')).toEqual(['2026-11-25:false'])
      expect(await datesOf('2026-12')).toEqual([])
      expect((await ledger.listRecurringRules())[0].endMonth).toBe('2026-11')
    })

    it('예정 회차에서 끄면 그 회차까지 남는다', async () => {
      await ledger.endRuleAfter(ruleId, '2027-01-25', today)
      expect(await datesOf('2026-12')).toEqual(['2026-12-25:true'])
      expect(await datesOf('2027-01')).toEqual(['2027-01-25:true'])
      expect(await datesOf('2027-02')).toEqual([])
      expect((await ledger.listRecurringRules())[0].endMonth).toBe('2027-01')
    })

    it('날짜를 앞당겨 이미 기록된 뒤 회차는 남고, 미리 고쳐 둔 예정 회차는 없어진다', async () => {
      await ledger.saveOccurrence(ruleId, '2026-12-25', { ...salary, date: '2026-11-28' })
      await ledger.saveOccurrence(ruleId, '2027-01-25', { ...salary, date: '2027-01-25', amount: 9 })
      await ledger.endRuleAfter(ruleId, '2026-11-25', today)
      expect(await datesOf('2026-11')).toEqual(['2026-11-25:false', '2026-11-28:false'])
      expect(await datesOf('2027-01')).toEqual([])
    })

    it('끝난 반복과 회차가 아닌 날짜는 거절한다', async () => {
      await expect(ledger.endRuleAfter(ruleId, '2026-10-24', today)).rejects.toThrow(
        '자동 기록 회차가 아닙니다.',
      )
      await ledger.endRuleAfter(ruleId, '2026-11-25', today)
      await expect(ledger.endRuleAfter(ruleId, '2026-11-25', today)).rejects.toThrow(
        '이미 끝난 자동 기록이에요.',
      )
      await expect(ledger.endRuleAfter('nope', '2026-11-25', today)).rejects.toMatchObject({
        kind: 'not_found',
      })
    })
  })
})

describe('매월 말일', () => {
  const today = '2026-12-01'
  const rent: TransactionInput = {
    type: 'expense',
    amount: 500_000,
    date: '2026-11-30',
    categoryId: 'expense-5',
    paymentMethod: null,
    memo: '월세',
  }
  let ids: number
  let ledger: ReturnType<typeof createLedger>

  beforeEach(() => {
    ids = 0
    ledger = createLedger(new MemoryStore(), {
      now: () => new Date('2026-12-01T01:00:00Z'),
      newId: () => `id-${++ids}`,
    })
  })

  const datesOf = async (month: string, on = today) =>
    (await ledger.listMonthEntries(month, on)).map((e) => `${e.date}:${e.planned}`).sort()

  it('30일에 시작해도 다음 달부터 말일에 기록하고, 예정도 말일로 보인다', async () => {
    const rule = await ledger.createRecurringRule(
      { frequency: 'monthly', monthEnd: true, endMonth: null, transaction: rent },
      today,
    )
    expect(rule).toMatchObject({ anchorDate: '2026-11-30', monthEnd: true })
    expect(await datesOf('2026-11')).toEqual(['2026-11-30:false'])
    expect(await datesOf('2026-12')).toEqual(['2026-12-31:true'])
    expect(await ledger.runRecurring('2027-03-01')).toBe(3) // 12/31, 1/31, 2/28
    expect(await datesOf('2027-02', '2027-03-01')).toEqual(['2027-02-28:false'])
  })

  it('보내지 않으면 지금처럼 고른 날짜에 기록한다', async () => {
    const rule = await ledger.createRecurringRule(
      { frequency: 'monthly', endMonth: null, transaction: rent },
      today,
    )
    expect(rule.monthEnd).toBe(false)
    expect(await datesOf('2026-12')).toEqual(['2026-12-30:true'])
  })

  it('매월이 아니거나 첫 날짜가 말일이 아니면 거절한다', async () => {
    await expect(
      ledger.createRecurringRule(
        { frequency: 'yearly', monthEnd: true, endMonth: null, transaction: rent },
        today,
      ),
    ).rejects.toThrow('말일 자동 기록은 매월만 고를 수 있어요.')
    await expect(
      ledger.createRecurringRule(
        { frequency: 'monthly', monthEnd: true, endMonth: null, transaction: { ...rent, date: '2026-11-29' } },
        today,
      ),
    ).rejects.toThrow('말일 자동 기록은 첫 날짜를 그달 말일로 고르세요.')
    expect(await ledger.listRecurringRules()).toEqual([])
  })

  it('이미 적은 내역도 매월 말일 반복으로 바꾼다', async () => {
    const tx = await ledger.createTransaction(rent)
    const rule = await ledger.makeRecurring(
      tx.id,
      { frequency: 'monthly', monthEnd: true, endMonth: null, transaction: rent },
      today,
    )
    expect(rule.monthEnd).toBe(true)
    expect(await datesOf('2026-12')).toEqual(['2026-12-31:true'])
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

  it('직접 적은 내역도 날짜가 오늘보다 뒤면 예정이고, 날짜가 되면 저장 없이 실제가 된다', async () => {
    const store = new MemoryStore()
    const ledger = createLedger(store)
    const ktx = await ledger.createTransaction({ ...lunch, date: '2026-12-25', amount: 35_800, memo: 'KTX' })
    await ledger.createTransaction({ ...lunch, date: '2026-11-29', amount: 5_000 })
    // 오늘 날짜로 적은 내역은 예정이 아니다
    expect((await ledger.listMonthEntries('2026-11', today)).map((e) => [e.date, e.planned])).toEqual([
      ['2026-11-29', false],
    ])
    expect((await ledger.listMonthEntries('2026-12', today)).map((e) => [e.id, e.planned])).toEqual([[ktx.id, true]])
    expect((await ledger.searchEntries('KTX', today)).items[0].planned).toBe(true)
    // 최근 달 합계도 날짜가 오기 전에는 세지 않는다
    expect((await ledger.monthTotals('2026-12', 1, today))[0].expense).toBe(0)
    const saved = copy(store.state)
    expect((await ledger.listMonthEntries('2026-12', '2026-12-25'))[0].planned).toBe(false)
    expect((await ledger.monthTotals('2026-12', 1, '2026-12-25'))[0].expense).toBe(35_800)
    // 날짜가 와도 저장된 내용은 그대로다(예정은 계산한 표시)
    expect(store.state).toEqual(saved)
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
    await expect(ledger.deleteCategory('expense-2', null)).rejects.toThrow('옮길 카테고리를 고르세요')
    await expect(ledger.deleteCategory('expense-2', 'income-1')).rejects.toThrow('같은 유형의 다른 카테고리')
    await expect(ledger.deleteCategory('expense-2', 'expense-2')).rejects.toThrow('같은 유형의 다른 카테고리')
    await ledger.deleteCategory('expense-2', 'expense-13') // 기타
    const raw = store.state!
    expect(raw.transactions.every((t) => t.categoryId !== 'expense-2')).toBe(true)
    expect(raw.recurringRules[0].values.map((v) => v.categoryId)).toEqual(['expense-13', 'expense-1'])
    expect(raw.transactions.find((t) => t.id === kept.id)?.updatedAt).toBe(kept.updatedAt)
  })

  it('유형마다 마지막 분류는 못 지운다', async () => {
    for (const id of ['income-2', 'income-3', 'income-4']) await ledger.deleteCategory(id, null)
    await expect(ledger.deleteCategory('income-1', null)).rejects.toThrow(
      /^카테고리가 하나는 있어야 해요\.$/,
    )
  })

  it('지운 분류 이름은 다시 만들 수 있다', async () => {
    await ledger.deleteCategory('expense-10', null)
    await expect(ledger.createCategory({ type: 'expense', name: '교육' })).resolves.toBeTruthy()
  })

  it('없는 분류는 지울 수 없다', async () => {
    await expect(ledger.deleteCategory('nope', null)).rejects.toThrow('없는 카테고리')
  })
})

describe('휴지통과 여러 건 지우기', () => {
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
  let ledger: ReturnType<typeof createLedger>
  let ids: number

  beforeEach(() => {
    store = new MemoryStore()
    ids = 0
    // 부를 때마다 1초씩 간다(지운 시각 순서가 갈리게)
    let clock = 0
    ledger = createLedger(store, {
      now: () => new Date(Date.UTC(2026, 10, 29, 0, 0, clock++)),
      newId: () => `id-${++ids}`,
    })
  })

  const failure = (promise: Promise<unknown>) =>
    promise.then(
      () => 'resolved',
      (e: unknown) => (e instanceof LedgerError ? { message: e.message, kind: e.kind } : e),
    )
  const missing = { message: '없는 내역입니다.', kind: 'not_found' }
  const trashIds = async () => (await ledger.listTrash()).map((t) => t.id)
  const monthIds = async (month: string) =>
    (await ledger.listMonthEntries(month, today)).map((e) => e.id).sort()

  it('휴지통은 지운 내역을 지운 시각이 늦은 순서로 준다. 내용은 지울 때 그대로', async () => {
    const a = await ledger.createTransaction(lunch)
    const b = await ledger.createTransaction({ ...lunch, amount: 5000 })
    await ledger.createTransaction({ ...lunch, amount: 7000 })
    expect(await ledger.listTrash()).toEqual([])
    await ledger.deleteTransaction(b.id)
    await ledger.deleteTransaction(a.id)
    const trash = await ledger.listTrash()
    expect(trash.map((t) => t.id)).toEqual([a.id, b.id])
    expect(trash[0]).toEqual({ ...a, deletedAt: expect.any(String) })
    expect(trash[0].deletedAt! > trash[1].deletedAt!).toBe(true)
  })

  it('여러 건을 한 번에 같은 시각으로 휴지통에 보낸다. 같은 시각이면 거래일이 늦은 것부터', async () => {
    const early = await ledger.createTransaction({ ...lunch, date: '2026-11-02' })
    const late = await ledger.createTransaction({ ...lunch, date: '2026-11-20' })
    const kept = await ledger.createTransaction(lunch)
    await ledger.deleteTransactions([early.id, late.id])
    expect(await monthIds('2026-11')).toEqual([kept.id])
    const trash = await ledger.listTrash()
    expect(trash.map((t) => t.id)).toEqual([late.id, early.id])
    expect(trash[0].deletedAt).toBe(trash[1].deletedAt)
  })

  it('여러 건 지우기: 같은 id가 여러 번 와도 한 번으로 보고, 이미 휴지통인 내역은 지운 시각 그대로', async () => {
    const a = await ledger.createTransaction(lunch)
    const b = await ledger.createTransaction(lunch)
    await ledger.deleteTransaction(a.id)
    const before = (await ledger.listTrash())[0].deletedAt
    await ledger.deleteTransactions([a.id, b.id, b.id])
    const trash = await ledger.listTrash()
    expect(trash.map((t) => t.id)).toEqual([b.id, a.id])
    expect(trash.find((t) => t.id === a.id)!.deletedAt).toBe(before)
  })

  it('여러 건 지우기: 없는 id가 하나라도 있으면 아무것도 바꾸지 않고 not_found', async () => {
    const a = await ledger.createTransaction(lunch)
    expect(await failure(ledger.deleteTransactions([a.id, 'nope']))).toEqual(missing)
    expect(await ledger.listTrash()).toEqual([])
    expect(await monthIds('2026-11')).toEqual([a.id])
  })

  it('여러 건 지우기: 계산한 예정 회차 id는 건너뛴다(단건 지우기와 같다)', async () => {
    const rule = await ledger.createRecurringRule(
      { frequency: 'monthly', endMonth: null, transaction: salary },
      today,
    )
    const a = await ledger.createTransaction(lunch)
    const virtualId = `rule:${rule.id}:2026-12-25`
    await ledger.deleteTransactions([virtualId, a.id])
    expect(await trashIds()).toEqual([a.id])
    expect(await ledger.listMonthEntries('2026-12', today)).toEqual([
      expect.objectContaining({ id: virtualId, planned: true }),
    ])
  })

  it('저장된 반복 회차를 지우면 그 회차만 휴지통으로 가고 반복은 계속된다. 그 회차는 다시 채우지 않는다', async () => {
    const rule = await ledger.createRecurringRule(
      { frequency: 'monthly', endMonth: null, transaction: salary },
      today,
    )
    const [oct] = await ledger.listMonthEntries('2026-10', today)
    const [nov] = await ledger.listMonthEntries('2026-11', today)
    await ledger.deleteTransactions([oct.id, nov.id])
    expect(await ledger.listTrash()).toEqual([
      expect.objectContaining({ id: nov.id, recurringRuleId: rule.id, occurrenceDate: '2026-11-25' }),
      expect.objectContaining({ id: oct.id, recurringRuleId: rule.id, occurrenceDate: '2026-10-25' }),
    ])
    expect(await ledger.runRecurring(today)).toBe(0)
    expect(await ledger.listMonthEntries('2026-11', today)).toEqual([])
    expect((await ledger.listRecurringRules()).map((r) => r.id)).toEqual([rule.id])
    expect(await ledger.listMonthEntries('2026-12', today)).toEqual([
      expect.objectContaining({ planned: true, date: '2026-12-25' }),
    ])
  })

  it('되살리면 목록과 사용 횟수로 돌아오고 휴지통에서 빠진다. 이미 살아 있는 내역은 그대로', async () => {
    const a = await ledger.createTransaction(lunch)
    const b = await ledger.createTransaction(lunch)
    const alive = await ledger.createTransaction(lunch)
    await ledger.deleteTransactions([a.id, b.id])
    await ledger.restoreTransactions([a.id, alive.id, a.id])
    expect(await trashIds()).toEqual([b.id])
    expect(await monthIds('2026-11')).toEqual([a.id, alive.id].sort())
    expect(await ledger.categoryUsage()).toEqual({ 'expense-2': 2 })
    // 되살린 내역은 지우기 전 그대로다(수정 시각도)
    expect(store.state!.transactions.find((t) => t.id === a.id)).toEqual(a)
  })

  it('되살리기: 없는 id(계산한 예정 회차 id 포함)가 하나라도 있으면 아무것도 바꾸지 않고 not_found', async () => {
    const rule = await ledger.createRecurringRule(
      { frequency: 'monthly', endMonth: null, transaction: salary },
      today,
    )
    const a = await ledger.createTransaction(lunch)
    await ledger.deleteTransaction(a.id)
    for (const bad of ['nope', `rule:${rule.id}:2026-12-25`]) {
      expect(await failure(ledger.restoreTransactions([a.id, bad]))).toEqual(missing)
      expect(await trashIds()).toEqual([a.id])
    }
  })

  it('반복 회차를 되살리면 그 회차가 다시 보이고, 채우기는 같은 회차를 두 번 만들지 않는다', async () => {
    const rule = await ledger.createRecurringRule(
      { frequency: 'monthly', endMonth: null, transaction: salary },
      today,
    )
    const [nov] = await ledger.listMonthEntries('2026-11', today)
    await ledger.deleteTransactions([nov.id])
    await ledger.restoreTransactions([nov.id])
    expect(await ledger.runRecurring(today)).toBe(0)
    expect(await ledger.listMonthEntries('2026-11', today)).toEqual([
      expect.objectContaining({ id: nov.id, recurringRuleId: rule.id, planned: false }),
    ])
  })

  it('반복 항목이 지워진 뒤 되살린 회차는 일반 내역으로 보이고, 날짜가 오기 전이면 예정이다', async () => {
    const rule = await ledger.createRecurringRule(
      { frequency: 'monthly', endMonth: null, transaction: salary },
      today,
    )
    // 12월 회차를 미리 고쳐 둔 뒤, 반복을 끝내 그 회차가 휴지통으로 가고 반복 항목을 목록에서 지운 경우
    const dec = await ledger.saveOccurrence(rule.id, '2026-12-25', { ...salary, date: '2026-12-25' })
    await ledger.endRule(rule.id, today)
    await ledger.removeRule(rule.id, today)
    expect(await trashIds()).toEqual([dec.id])
    await ledger.restoreTransactions([dec.id])
    expect(await ledger.listMonthEntries('2026-12', today)).toEqual([
      expect.objectContaining({ id: dec.id, recurringRuleId: rule.id, planned: true }),
    ])
  })

  it('분류를 지우면 휴지통 내역도 옮겨지므로 되살린 내역의 분류는 늘 있다', async () => {
    const a = await ledger.createTransaction(lunch)
    await ledger.deleteTransaction(a.id)
    await ledger.deleteCategory('expense-2', 'expense-13')
    expect((await ledger.listTrash())[0].categoryId).toBe('expense-13')
    await ledger.restoreTransactions([a.id])
    expect((await ledger.listMonthEntries('2026-11', today))[0].categoryId).toBe('expense-13')
  })
})

describe('이 회차만 건너뛰기', () => {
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
  let ledger: ReturnType<typeof createLedger>
  let rule: RecurringRule
  let ids: number

  beforeEach(async () => {
    store = new MemoryStore()
    ids = 0
    // 부를 때마다 1초씩 간다(지운 시각이 갈리게)
    let clock = 0
    ledger = createLedger(store, {
      now: () => new Date(Date.UTC(2026, 10, 29, 0, 0, clock++)),
      newId: () => `id-${++ids}`,
    })
    // 9·10·11월 회차는 저장되고 12월부터는 예정이다
    rule = await ledger.createRecurringRule(
      { frequency: 'monthly', endMonth: null, transaction: salary },
      today,
    )
  })

  const failure = (promise: Promise<unknown>) =>
    promise.then(
      () => 'resolved',
      (e: unknown) => (e instanceof LedgerError ? { message: e.message, kind: e.kind } : e),
    )
  const entriesIn = (month: string) => ledger.listMonthEntries(month, today)

  it('저장된 회차: 그 회차만 휴지통으로 보내고 그 내역을 돌려준다. 반복은 그대로 이어지고 다시 채우지 않는다', async () => {
    const [nov] = await entriesIn('2026-11')
    const before = await ledger.listRecurringRules()
    const skipped = await ledger.skipOccurrence(rule.id, '2026-11-25')
    const { planned: _planned, ...stored } = nov
    expect(skipped).toEqual({ ...stored, deletedAt: expect.any(String) })
    expect(await ledger.listTrash()).toEqual([skipped])
    expect(await entriesIn('2026-11')).toEqual([])
    expect(await ledger.listRecurringRules()).toEqual(before)
    expect(await ledger.runRecurring(today)).toBe(0)
    expect(await entriesIn('2026-12')).toEqual([
      expect.objectContaining({ date: '2026-12-25', planned: true }),
    ])
  })

  it('예정 회차: 그 회차 내용으로 만들어 처음부터 휴지통에 넣는다. 날짜가 와도 다시 만들지 않는다', async () => {
    // 1월부터 금액이 바뀐 이력이 있으면 그 회차의 내용(valuesAt)을 쓴다
    await ledger.updateFromOccurrence(rule.id, '2027-01-25', {
      type: 'income',
      amount: 3_800_000,
      categoryId: 'income-1',
      paymentMethod: null,
      memo: '월급',
    })
    const before = await ledger.listRecurringRules()
    const skipped = await ledger.skipOccurrence(rule.id, '2027-02-25')
    expect(skipped).toEqual({
      id: 'id-5',
      type: 'income',
      amount: 3_800_000,
      date: '2027-02-25',
      categoryId: 'income-1',
      paymentMethod: null,
      memo: '월급',
      merchant: null,
      owner: 'shared',
      excludeFromTotal: false,
      recurringRuleId: rule.id,
      occurrenceDate: '2027-02-25',
      createdAt: skipped.deletedAt,
      updatedAt: skipped.deletedAt,
      deletedAt: expect.any(String),
    })
    expect(await ledger.listTrash()).toEqual([skipped])
    expect(await entriesIn('2027-02')).toEqual([])
    expect(await entriesIn('2027-01')).toEqual([expect.objectContaining({ planned: true })])
    expect(await entriesIn('2027-03')).toEqual([expect.objectContaining({ planned: true })])
    expect(await ledger.listRecurringRules()).toEqual(before)
    // 12월·1월 회차만 새로 저장하고 건너뛴 2월 회차는 만들지 않는다
    expect(await ledger.runRecurring('2027-02-26')).toBe(2)
    expect(await ledger.listMonthEntries('2027-02', '2027-02-26')).toEqual([])
  })

  it('되살리면 그 회차가 다시 생긴다. 날짜가 오지 않았으면 예정으로, 지났으면 기록으로', async () => {
    const [nov] = await entriesIn('2026-11')
    const past = await ledger.skipOccurrence(rule.id, '2026-11-25')
    const future = await ledger.skipOccurrence(rule.id, '2026-12-25')
    await ledger.restoreTransactions([past.id, future.id])
    expect(await ledger.listTrash()).toEqual([])
    expect(await entriesIn('2026-11')).toEqual([nov])
    expect(await entriesIn('2026-12')).toEqual([
      expect.objectContaining({ id: future.id, date: '2026-12-25', planned: true }),
    ])
    // 되살린 예정 회차는 날짜가 와도 두 번 만들지 않는다
    expect(await ledger.runRecurring('2026-12-26')).toBe(0)
  })

  it('이미 휴지통이면 그 내역을 그대로 돌려주고 아무것도 바꾸지 않는다', async () => {
    const first = await ledger.skipOccurrence(rule.id, '2026-12-25')
    const saved = copy(store.state)
    expect(await ledger.skipOccurrence(rule.id, '2026-12-25')).toEqual(first)
    expect(store.state).toEqual(saved)
    // 이 회차만 지운 저장 회차도 같다
    const [oct] = await entriesIn('2026-10')
    await ledger.deleteTransaction(oct.id)
    const trashed = (await ledger.listTrash()).find((t) => t.id === oct.id)
    expect(await ledger.skipOccurrence(rule.id, '2026-10-25')).toEqual(trashed)
  })

  it('미리 고쳐 둔 예정 회차는 고친 내용 그대로 휴지통으로 간다(새로 만들지 않는다)', async () => {
    const edited = await ledger.saveOccurrence(rule.id, '2026-12-25', {
      ...salary,
      date: '2026-12-24',
      amount: 9,
    })
    const skipped = await ledger.skipOccurrence(rule.id, '2026-12-25')
    expect(skipped).toEqual({ ...edited, deletedAt: expect.any(String) })
    expect(store.state!.transactions.filter((t) => t.occurrenceDate === '2026-12-25')).toHaveLength(1)
  })

  it('반복이 끝난 뒤로 남은 저장 회차(날짜를 앞당겨 기록한 회차)도 건너뛸 수 있다', async () => {
    const early = await ledger.saveOccurrence(rule.id, '2026-12-25', { ...salary, date: '2026-11-28' })
    await ledger.endRule(rule.id, today)
    expect((await ledger.listRecurringRules())[0].endMonth).toBe('2026-11')
    const skipped = await ledger.skipOccurrence(rule.id, '2026-12-25')
    expect(skipped).toEqual({ ...early, deletedAt: expect.any(String) })
    expect(await ledger.listTrash()).toEqual([skipped])
  })

  it('없는 반복 항목은 not_found, 회차가 아닌 날짜(종료 밖 포함)는 invalid. 아무것도 바꾸지 않는다', async () => {
    await ledger.endRule(rule.id, today)
    const saved = copy(store.state)
    expect(await failure(ledger.skipOccurrence('nope', '2026-11-25'))).toEqual({
      message: '없는 자동 기록입니다.',
      kind: 'not_found',
    })
    for (const date of ['2026-11-24', '2026-08-25', '2026-12-25']) {
      expect(await failure(ledger.skipOccurrence(rule.id, date))).toEqual({
        message: '자동 기록 회차가 아닙니다.',
        kind: 'invalid',
      })
    }
    expect(store.state).toEqual(saved)
  })
})

describe('분배', () => {
  const today = '2026-11-29'
  let store: MemoryStore
  let ids: number
  const make = () =>
    createLedger(store, { now: () => new Date('2026-11-29T01:00:00Z'), newId: () => `id-${++ids}` })
  /** 다섯 줄 분배 입력 */
  const lines = (shared: number, jinwoo = 0, iseo = 0, fixed = 0, saving = 0): AllocationLine[] => [
    { line: 'shared', amount: shared, daily: true },
    { line: 'jinwoo', amount: jinwoo, daily: false },
    { line: 'iseo', amount: iseo, daily: false },
    { line: 'fixed', amount: fixed },
    { line: 'saving', amount: saving },
  ]

  beforeEach(() => {
    store = new MemoryStore()
    ids = 0
  })

  it('시작하면 다섯 줄 모두 0원, 하루 금액 보기는 공용만 켠다. 투자·용돈 분류가 없으면 만든다', async () => {
    const ledger = make()
    const started = await ledger.startAllocation(today)
    expect(started).toEqual({
      from: '2026-11',
      lines: [
        { line: 'shared', amount: 0, daily: true },
        { line: 'jinwoo', amount: 0, daily: false },
        { line: 'iseo', amount: 0, daily: false },
        { line: 'fixed', amount: 0 },
        { line: 'saving', amount: 0 },
      ],
    })
    // 고정·저축·투자 줄에는 하루 금액 보기 칸이 없다
    expect(started.lines[3]).not.toHaveProperty('daily')
    expect(started.lines[4]).not.toHaveProperty('daily')
    const expenses = (await ledger.listCategories()).filter((c) => c.type === 'expense')
    const byName = (name: string) => expenses.find((c) => c.name === name)
    expect(byName('투자')).toMatchObject({ excludeFromTotal: true, icon: null, color: null })
    expect(byName('비상금')).toBeUndefined()
    expect(byName('용돈')).toMatchObject({
      excludeFromTotal: false,
      icon: null,
      color: null,
      monthlyLimit: null,
    })
    expect(await ledger.allocationFor('2026-11')).toEqual({ allocation: started, started: true })
  })

  it('시작할 때 이미 있는 분류는 다시 만들지 않는다', async () => {
    const ledger = make()
    await ledger.createCategory({ type: 'expense', name: '용돈' })
    await ledger.startAllocation(today)
    const pockets = (await ledger.listCategories()).filter((c) => c.type === 'expense' && c.name === '용돈')
    expect(pockets).toHaveLength(1)
  })

  it('두 번 시작은 거부한다', async () => {
    const ledger = make()
    await ledger.startAllocation(today)
    await expect(ledger.startAllocation(today)).rejects.toThrow('이미 예산을 시작했어요')
  })

  it('같은 달 다시 저장하면 덮어쓰고, 다음 달 저장은 지난달을 남긴다', async () => {
    const ledger = make()
    await ledger.startAllocation(today)
    await ledger.saveAllocation('2026-11', lines(1_000_000), today)
    const saved = await ledger.saveAllocation('2026-11', lines(1_000_000, 0, 0, 810_000, 500_000), today)
    expect(store.state!.allocations).toHaveLength(1)
    expect((await ledger.allocationFor('2026-11')).allocation).toEqual(saved)
    expect(saved.lines[3]).toEqual({ line: 'fixed', amount: 810_000 })
    expect(saved.lines[4]).toEqual({ line: 'saving', amount: 500_000 })

    const dec = await ledger.saveAllocation(
      '2026-12',
      lines(500_000, 700_000, 500_000, 810_000, 1_500_000),
      '2026-12-03',
    )
    expect(dec.from).toBe('2026-12')
    expect((await ledger.allocationFor('2026-11')).allocation).toEqual(saved)
    expect((await ledger.allocationFor('2026-12')).allocation).toEqual(dec)
    expect((await ledger.allocationFor('2027-03')).allocation).toEqual(dec)
  })

  it('앞으로의 달에 저장하면 그 달부터 적용되고, 그 전 달은 그대로다', async () => {
    const ledger = make()
    const started = await ledger.startAllocation(today)
    const jan = await ledger.saveAllocation('2027-01', lines(700_000, 300_000), today)
    expect(jan.from).toBe('2027-01')
    expect((await ledger.allocationFor('2026-11')).allocation).toEqual(started)
    expect((await ledger.allocationFor('2026-12')).allocation).toEqual(started)
    expect((await ledger.allocationFor('2027-01')).allocation).toEqual(jan)
    expect((await ledger.allocationFor('2027-03')).allocation).toEqual(jan)
  })

  it('앞 달을 저장해도 따로 정해 둔 뒤 달은 그대로고, 따로 정하지 않은 달은 앞 달을 이어받는다', async () => {
    const ledger = make()
    await ledger.startAllocation(today)
    const jan = await ledger.saveAllocation('2027-01', lines(700_000), today)
    const nov = await ledger.saveAllocation('2026-11', lines(1_000_000), today)
    const mar = await ledger.saveAllocation('2027-03', lines(300_000), today)
    const dec = await ledger.saveAllocation('2026-12', lines(900_000), today)
    // 저장한 순서와 상관없이 달 순서로 둔다
    expect(store.state!.allocations.map((a) => a.from)).toEqual(['2026-11', '2026-12', '2027-01', '2027-03'])
    expect((await ledger.allocationFor('2026-11')).allocation).toEqual(nov)
    expect((await ledger.allocationFor('2026-12')).allocation).toEqual(dec)
    expect((await ledger.allocationFor('2027-01')).allocation).toEqual(jan)
    expect((await ledger.allocationFor('2027-02')).allocation).toEqual(jan)
    expect((await ledger.allocationFor('2027-03')).allocation).toEqual(mar)
  })

  it('지난달 분배는 저장하지 않는다', async () => {
    const ledger = make()
    await ledger.startAllocation(today)
    const before = copy(store.state)
    await expect(ledger.saveAllocation('2026-10', lines(1_000_000), today)).rejects.toMatchObject({
      message: '지난달 예산은 바꿀 수 없어요.',
      kind: 'invalid',
    })
    expect(store.state).toEqual(before)
  })

  it('시작 전 달은 분배가 없다', async () => {
    const ledger = make()
    expect(await ledger.allocationFor('2026-11')).toEqual({ allocation: null, started: false })
    await ledger.startAllocation(today)
    expect(await ledger.allocationFor('2026-10')).toEqual({ allocation: null, started: true })
  })

  it('줄은 순서와 상관없이 받아 다섯 줄 순서로 저장한다. 하루 금액 보기가 빠진 몫 줄은 꺼짐, 고정·저축·투자 줄은 칸이 없다', async () => {
    const ledger = make()
    await ledger.startAllocation(today)
    const saved = await ledger.saveAllocation(
      '2026-11',
      [
        { line: 'saving', amount: 5, daily: false },
        { line: 'fixed', amount: 4, daily: false },
        { line: 'iseo', amount: 3, daily: true },
        { line: 'jinwoo', amount: 2 },
        { line: 'shared', amount: 1, daily: false },
      ],
      today,
    )
    expect(saved.lines).toEqual([
      { line: 'shared', amount: 1, daily: false },
      { line: 'jinwoo', amount: 2, daily: false },
      { line: 'iseo', amount: 3, daily: true },
      { line: 'fixed', amount: 4 },
      { line: 'saving', amount: 5 },
    ])
    expect(saved.lines[3]).not.toHaveProperty('daily')
    expect(saved.lines[4]).not.toHaveProperty('daily')
    expect((await ledger.allocationFor('2026-11')).allocation).toEqual(saved)
  })

  it('잘못된 분배는 저장하지 않는다: 다섯 줄(줄마다 한 번), 계획 금액은 0 이상 정수, 하루 금액 보기는 참·거짓', async () => {
    const ledger = make()
    await ledger.startAllocation(today)
    const before = copy(store.state)
    const valid = lines(0)
    const [shared, jinwoo, iseo, fixed, saving] = valid
    const cases: [unknown[], string][] = [
      [valid.slice(0, 4), '예산 줄을 확인하세요.'],
      // 고정 줄이 없는 네 줄(예전 모양)은 저장하지 않는다
      [[shared, jinwoo, iseo, saving], '예산 줄을 확인하세요.'],
      [[...valid, { line: 'shared', amount: 0 }], '예산 줄을 확인하세요.'],
      [[shared, shared, iseo, fixed, saving], '예산 줄을 확인하세요.'],
      [[shared, jinwoo, iseo, fixed, fixed], '예산 줄을 확인하세요.'],
      [[shared, jinwoo, iseo, fixed, { line: 'invest', amount: 0 }], '예산 줄을 확인하세요.'],
      [[], '예산 줄을 확인하세요.'],
      [[{ ...shared, amount: -1 }, jinwoo, iseo, fixed, saving], '예산 금액을 확인하세요.'],
      [[{ ...shared, amount: 1.5 }, jinwoo, iseo, fixed, saving], '예산 금액을 확인하세요.'],
      [[shared, jinwoo, iseo, { ...fixed, amount: -1 }, saving], '예산 금액을 확인하세요.'],
      [[shared, jinwoo, iseo, fixed, { ...saving, amount: 2_147_483_648 }], '예산 금액을 확인하세요.'],
      [[shared, jinwoo, iseo, fixed, { ...saving, amount: '1' }], '예산 금액을 확인하세요.'],
      [[{ ...shared, daily: 'yes' }, jinwoo, iseo, fixed, saving], '하루 금액 보기 여부를 확인하세요.'],
      [[shared, { ...jinwoo, daily: null }, iseo, fixed, saving], '하루 금액 보기 여부를 확인하세요.'],
      // 고정·저축·투자 줄에는 하루 금액 보기가 없다
      [[shared, jinwoo, iseo, { ...fixed, daily: true }, saving], '하루 금액 보기 여부를 확인하세요.'],
      [[shared, jinwoo, iseo, fixed, { ...saving, daily: true }], '하루 금액 보기 여부를 확인하세요.'],
    ]
    for (const [next, message] of cases) {
      await expect(ledger.saveAllocation('2026-11', next as AllocationLine[], today), message).rejects.toThrow(message)
    }
    expect(store.state).toEqual(before)
  })

  it('분류를 지워도 분배는 그대로다(분배는 분류를 갖지 않는다)', async () => {
    const ledger = make()
    await ledger.startAllocation(today)
    const saved = await ledger.saveAllocation('2026-11', lines(1, 2, 3, 4, 5), today)
    await ledger.createTransaction({
      type: 'expense',
      amount: 9000,
      date: '2026-11-20',
      categoryId: 'expense-2',
      paymentMethod: null,
      memo: null,
    })
    await ledger.deleteCategory('expense-2', 'expense-13') // 외식 → 기타
    await ledger.deleteCategory('expense-12', null) // 저축(쓰지 않음)
    expect(store.state!.allocations).toEqual([saved])
  })
})

describe('옛 기록 가져오기', () => {
  const today = '2026-11-29'
  let server: MemoryStore
  let newIds: number
  // 서버 장부: 기본 분류 id가 화면과 다르다(서버는 uuid)
  const serverLedger = () =>
    createLedger(server, {
      now: () => new Date('2026-11-29T03:00:00Z'),
      newId: () => `new-${++newIds}`,
    })

  /** 화면 저장소에서 실제로 쓰던 것처럼 만든 옛 장부 */
  async function oldLedger(): Promise<LedgerState> {
    const store = new MemoryStore()
    let ids = 0
    let tick = 0
    const local = createLedger(store, {
      now: () => new Date(Date.UTC(2026, 9, 1, 0, 0, tick++)),
      newId: () => `old-${++ids}`,
    })
    const pet = await local.createCategory({ type: 'expense', name: '반려동물' })
    await local.createTransaction(lunch)
    const trashed = await local.createTransaction({ ...lunch, amount: 3000, categoryId: 'expense-1' })
    await local.deleteTransaction(trashed.id)
    await local.createTransaction({
      type: 'income',
      amount: 3_000_000,
      date: '2026-11-25',
      categoryId: 'income-1',
      paymentMethod: null,
      memo: null,
    })
    // 월세: 9·10·11월 회차가 채워지고, 10월부터 금액·분류가 바뀐 이력이 있다
    const rent = await local.createRecurringRule(
      {
        frequency: 'monthly',
        endMonth: '2026-11',
        transaction: { ...lunch, amount: 500_000, date: '2026-09-25', categoryId: 'expense-5' },
      },
      today,
    )
    await local.updateFromOccurrence(rent.id, '2026-10-25', {
      type: 'expense',
      amount: 550_000,
      categoryId: pet.id,
      paymentMethod: null,
      memo: '월세',
    })
    // 끝내고 목록에서 지운 반복: 기록된 내역은 지운 반복 id를 그대로 갖고 있다
    const gym = await local.createRecurringRule(
      {
        frequency: 'monthly',
        endMonth: null,
        transaction: { ...lunch, amount: 70_000, date: '2026-10-05', categoryId: 'expense-9' },
      },
      today,
    )
    await local.endRule(gym.id, today)
    await local.removeRule(gym.id, today)
    // 분배: 10월에 시작하고 11월에 공용·저축·투자 계획을 적었다
    const started = await local.startAllocation('2026-10-15')
    await local.saveAllocation(
      '2026-11',
      started.lines.map((l) =>
        l.line === 'shared' ? { ...l, amount: 1_200_000 } : l.line === 'saving' ? { ...l, amount: 500_000 } : l,
      ),
      '2026-11-02',
    )
    return copy(store.state!)
  }

  /** id를 이름·순번으로 바꾼 장부. id만 바뀌고 내용과 참조가 같은지 비교한다 */
  function named(state: LedgerState) {
    const category = new Map(state.categories.map((c) => [c.id, `${c.type}:${c.name}`]))
    const rules = new Map(state.recurringRules.map((r, i) => [r.id, `rule#${i}`]))
    return {
      categories: state.categories.map(({ id: _id, ...c }) => c),
      transactions: state.transactions.map(({ id: _id, ...t }) => ({
        ...t,
        categoryId: category.get(t.categoryId),
        recurringRuleId:
          t.recurringRuleId === null ? null : (rules.get(t.recurringRuleId) ?? 'removed-rule'),
      })),
      recurringRules: state.recurringRules.map(({ id: _id, ...r }) => ({
        ...r,
        values: r.values.map((v) => ({ ...v, categoryId: category.get(v.categoryId) })),
      })),
      // 분배 줄은 id·분류를 갖지 않아 그대로 비교한다
      allocations: state.allocations,
    }
  }

  beforeEach(() => {
    server = new MemoryStore((type, index) => `server-${type}-${index}`)
    newIds = 0
  })

  it('아이콘·색 칸이 없는 옛 분류는 기본 모양(null)으로, 고른 값은 그대로 가져온다', async () => {
    const local = await oldLedger()
    for (const c of local.categories) {
      delete (c as Partial<Category>).icon
      delete (c as Partial<Category>).color
    }
    local.categories[0] = { ...local.categories[0], icon: '비', color: 'red' }
    // 예전에 고른 이모지는 기본 글자로 받는다
    local.categories[1] = { ...local.categories[1], icon: '🍜' }
    await serverLedger().importState(local)
    const saved = server.state!.categories
    expect(saved[0]).toMatchObject({ name: '식비', icon: '비', color: 'red' })
    expect(saved.slice(1).every((c) => c.icon === null && c.color === null)).toBe(true)
  })

  it('한도 칸이 없는 옛 분류는 한도 없음(null)으로, 둔 한도는 그대로 가져온다', async () => {
    const local = await oldLedger()
    for (const c of local.categories) delete (c as Partial<Category>).monthlyLimit
    local.categories[1] = { ...local.categories[1], monthlyLimit: 300_000 }
    await serverLedger().importState(local)
    const saved = server.state!.categories
    expect(saved[1]).toMatchObject({ name: '외식', monthlyLimit: 300_000 })
    expect(saved.filter((_, i) => i !== 1).every((c) => c.monthlyLimit === null)).toBe(true)
  })

  // 예전 모양(분류를 묶던 항목·네 줄)의 분배는 요청 검증(importLedgerSchema)과 화면의 옛 장부 읽기가 다섯 줄로 바꿔 넘긴다
  it('분배 줄은 저장할 때처럼 다듬어 가져온다(다섯 줄 순서, 하루 금액 보기가 빠진 몫 줄은 꺼짐)', async () => {
    const local = await oldLedger()
    const [shared, jinwoo, iseo, fixed, saving] = local.allocations[1].lines
    local.allocations[1].lines = [saving, fixed, { line: 'iseo', amount: iseo.amount }, jinwoo, shared]
    await serverLedger().importState(local)
    expect(server.state!.allocations[1].lines).toEqual([
      { line: 'shared', amount: 1_200_000, daily: true },
      { line: 'jinwoo', amount: 0, daily: false },
      { line: 'iseo', amount: 0, daily: false },
      { line: 'fixed', amount: 0 },
      { line: 'saving', amount: 500_000 },
    ])
  })

  it('가맹점 칸이 없는 옛 내역은 가맹점 없음(null)으로, 둔 가맹점은 다듬어 가져온다', async () => {
    const local = await oldLedger()
    for (const t of local.transactions) delete (t as Partial<Transaction>).merchant
    local.transactions[0] = { ...local.transactions[0], merchant: '  스타벅스  ' }
    await serverLedger().importState(local)
    const saved = server.state!.transactions
    expect(saved[0].merchant).toBe('스타벅스')
    expect(saved.slice(1).every((t) => t.merchant === null)).toBe(true)
  })

  it('몫 칸이 없는 옛 내역·반복 이력은 공용으로, 고른 몫은 그대로 가져온다', async () => {
    const local = await oldLedger()
    for (const t of local.transactions) delete (t as Partial<Transaction>).owner
    for (const r of local.recurringRules) for (const v of r.values) delete (v as Partial<RuleValues>).owner
    local.transactions[0] = { ...local.transactions[0], owner: 'iseo' }
    local.recurringRules[0].values[1] = { ...local.recurringRules[0].values[1], owner: 'jinwoo' }
    await serverLedger().importState(local)
    const saved = server.state!
    expect(saved.transactions[0].owner).toBe('iseo')
    expect(saved.transactions.slice(1).every((t) => t.owner === 'shared')).toBe(true)
    expect(saved.recurringRules[0].values.map((v) => v.owner)).toEqual(['shared', 'jinwoo'])
  })

  it('말일 여부(monthEnd)가 없는 옛 반복은 말일 반복이 아닌 것으로 가져온다', async () => {
    const local = await oldLedger()
    for (const rule of local.recurringRules) delete (rule as Partial<RecurringRule>).monthEnd
    await serverLedger().importState(local)
    expect(server.state!.recurringRules.map((r) => r.monthEnd)).toEqual([false])
  })

  it('빈 장부에 옛 장부를 통째로 넣는다. 모든 id를 새로 만들고 참조는 그대로 잇는다', async () => {
    const local = await oldLedger()
    expect(local.transactions.some((t) => t.deletedAt !== null)).toBe(true)
    const counts = await serverLedger().importState(local)
    expect(counts).toEqual({
      categories: local.categories.length,
      transactions: local.transactions.length,
      recurringRules: 1,
      allocations: 2,
    })
    expect(counts.transactions).toBe(8) // 내역 3 + 월세 3회 + 지운 반복 2회
    const saved = server.state!
    expect(named(saved)).toEqual(named(local))
    // 서버의 기본 분류는 옛 분류로 바뀌고, 옛 id는 어디에도 남지 않는다
    expect(JSON.stringify(saved)).not.toMatch(/server-|expense-\d|income-\d|old-/)
    const ids = [
      ...saved.categories.map((c) => c.id),
      ...saved.transactions.map((t) => t.id),
      ...saved.recurringRules.map((r) => r.id),
    ]
    expect(ids.every((id) => id.startsWith('new-'))).toBe(true)
    expect(new Set(ids).size).toBe(ids.length)
    // 월세 회차는 새 반복 id를 가리킨다
    const rent = saved.recurringRules[0]
    expect(saved.transactions.filter((t) => t.recurringRuleId === rent.id)).toHaveLength(3)
    // 지운 반복의 회차 둘은 같은 새 id를 함께 쓴다(어느 반복에서 왔는지는 그대로)
    const removed = saved.transactions.filter(
      (t) => t.recurringRuleId !== null && t.recurringRuleId !== rent.id,
    )
    expect(removed).toHaveLength(2)
    expect(removed[0].recurringRuleId).toMatch(/^new-/)
    expect(removed[1].recurringRuleId).toBe(removed[0].recurringRuleId)
    // 분배는 달마다 다섯 줄 그대로 옮긴다
    expect(saved.allocations.map((a) => [a.from, a.lines.map((l) => l.amount)])).toEqual([
      ['2026-10', [0, 0, 0, 0, 0]],
      ['2026-11', [1_200_000, 0, 0, 0, 500_000]],
    ])
    // 반복 회차 채우기와 예정 내역이 새 id로 그대로 돈다(이미 있는 회차는 다시 만들지 않는다)
    const ledger = serverLedger()
    expect(await ledger.runRecurring(today)).toBe(0)
    const november2026 = await ledger.listMonthEntries('2026-11', today)
    expect(november2026.filter((t) => t.recurringRuleId === rent.id)).toHaveLength(1)
  })

  it('옛 장부의 글자는 장부 코어처럼 다듬는다', async () => {
    const local = await oldLedger()
    local.categories[0].name = '  식비  '
    local.transactions[0].memo = '  점심 '
    local.transactions[0].paymentMethod = '   '
    // 수입 분류는 합계 제외를 켤 수 없다
    local.categories.find((c) => c.type === 'income')!.excludeFromTotal = true
    await serverLedger().importState(local)
    const saved = server.state!
    expect(saved.categories[0].name).toBe('식비')
    expect(saved.transactions[0]).toMatchObject({ memo: '점심', paymentMethod: null })
    expect(saved.categories.filter((c) => c.type === 'income').every((c) => !c.excludeFromTotal)).toBe(
      true,
    )
  })

  it('분류만 있는 서버에는 넣을 수 있다(분류도 옛 것으로 바뀐다)', async () => {
    await serverLedger().createCategory({ type: 'expense', name: '서버에서 만든 카테고리' })
    await serverLedger().importState(await oldLedger())
    expect(server.state!.categories.map((c) => c.name)).not.toContain('서버에서 만든 카테고리')
  })

  it('서버 장부에 내역(휴지통 포함)·반복·분배가 하나라도 있으면 conflict', async () => {
    const local = await oldLedger()
    const serverLunch = { ...lunch, categoryId: 'server-expense-1' }
    const setups: ((ledger: ReturnType<typeof serverLedger>) => Promise<unknown>)[] = [
      (l) => l.createTransaction(serverLunch),
      async (l) => l.deleteTransaction((await l.createTransaction(serverLunch)).id),
      (l) =>
        l.createRecurringRule(
          { frequency: 'monthly', endMonth: null, transaction: { ...serverLunch, date: '2026-12-01' } },
          today,
        ),
      (l) => l.startAllocation(today),
    ]
    for (const setup of setups) {
      server = new MemoryStore((type, index) => `server-${type}-${index}`)
      await setup(serverLedger())
      const before = copy(server.state)
      const error = await serverLedger()
        .importState(local)
        .catch((e: unknown) => e)
      expect(error).toBeInstanceOf(LedgerError)
      expect(error).toMatchObject({
        kind: 'conflict',
        message: '서버 장부에 이미 기록이 있어 옮길 수 없어요.',
      })
      expect(server.state).toEqual(before)
    }
  })

  it('규칙에 맞지 않는 옛 장부는 invalid로 거부하고 아무것도 바꾸지 않는다', async () => {
    const valid = await oldLedger()
    const cases: [string, (s: LedgerState) => void][] = [
      ['금액을 1원 이상 정수로 입력하세요.', (s) => (s.transactions[0].amount = -1)],
      ['카테고리를 고르세요.', (s) => (s.transactions[0].categoryId = 'nope')],
      ['카테고리를 고르세요.', (s) => (s.transactions[0].categoryId = 'income-1')],
      ['날짜를 확인하세요.', (s) => (s.transactions[0].date = '2026-02-30')],
      ['수입인지 지출인지 고르세요.', (s) => (s.categories[0].type = 'transfer' as 'income')],
      ['카테고리 이름을 입력하세요.', (s) => (s.categories[0].name = '  ')],
      ['이미 있는 카테고리예요.', (s) => (s.categories[1].name = ' 식비 ')],
      ['같은 id가 여러 번 있어요.', (s) => (s.categories[1].id = s.categories[0].id)],
      ['카테고리 순서를 확인하세요.', (s) => (s.categories[0].sortOrder = 1.5)],
      ['색을 목록에서 고르세요.', (s) => (s.categories[0].color = 'crimson' as 'red')],
      ['한도는 1원 이상 정수로 입력하세요.', (s) => (s.categories[0].monthlyLimit = 0)],
      [
        '수입 카테고리에는 한도를 둘 수 없어요.',
        (s) => (s.categories.find((c) => c.type === 'income')!.monthlyLimit = 1_000),
      ],
      [
        '카테고리가 하나는 있어야 해요.',
        (s) => {
          s.categories = s.categories.filter((c) => c.type === 'expense')
          s.transactions = s.transactions.filter((t) => t.type === 'expense')
        },
      ],
      ['기록 시각을 확인하세요.', (s) => (s.transactions[0].createdAt = '어제')],
      ['기록 시각을 확인하세요.', (s) => (s.transactions[0].deletedAt = '')],
      ['자동 기록 회차를 확인하세요.', (s) => (s.transactions[3].occurrenceDate = null)],
      ['자동 기록 회차를 확인하세요.', (s) => (s.transactions[3].occurrenceDate = '2026-09-31')],
      [
        '같은 자동 기록 회차가 두 번 있어요.',
        (s) => (s.transactions[4].occurrenceDate = s.transactions[3].occurrenceDate),
      ],
      ['기록 주기를 고르세요.', (s) => (s.recurringRules[0].frequency = 'weekly' as 'monthly')],
      ['날짜를 확인하세요.', (s) => (s.recurringRules[0].anchorDate = '2026-9-25')],
      ['날짜를 확인하세요.', (s) => (s.recurringRules[0].endMonth = '2026-13')],
      ['종료는 시작보다 이를 수 없어요.', (s) => (s.recurringRules[0].endMonth = '2026-08')],
      ['자동 기록 이력을 확인하세요.', (s) => (s.recurringRules[0].values = [])],
      ['자동 기록 이력을 확인하세요.', (s) => s.recurringRules[0].values.reverse()],
      ['자동 기록 이력을 확인하세요.', (s) => (s.recurringRules[0].values[0].from = '2026-09-26')],
      ['금액을 1원 이상 정수로 입력하세요.', (s) => (s.recurringRules[0].values[1].amount = 0)],
      ['누구 몫인지 고르세요.', (s) => (s.transactions[0].owner = 'mom' as Owner)],
      ['누구 몫인지 고르세요.', (s) => (s.recurringRules[0].values[1].owner = '진우' as Owner)],
      ['같은 id가 여러 번 있어요.', (s) => s.recurringRules.push(copy(s.recurringRules[0]))],
      ['기록 시각을 확인하세요.', (s) => (s.recurringRules[0].updatedAt = 'nope')],
      ['예산 달을 확인하세요.', (s) => (s.allocations[0].from = '2026-13')],
      ['예산 달을 확인하세요.', (s) => (s.allocations[1].from = s.allocations[0].from)],
      ['예산 줄을 확인하세요.', (s) => s.allocations[0].lines.pop()],
      ['예산 줄을 확인하세요.', (s) => (s.allocations[0].lines[1].line = 'shared')],
      ['예산 금액을 확인하세요.', (s) => (s.allocations[0].lines[0].amount = -1)],
      [
        '하루 금액 보기 여부를 확인하세요.',
        (s) => (s.allocations[0].lines[0].daily = 'yes' as unknown as boolean),
      ],
    ]
    for (const [message, breakIt] of cases) {
      server = new MemoryStore((type, index) => `server-${type}-${index}`)
      const before = copy(await server.load())
      const broken = copy(valid)
      breakIt(broken)
      const error = await serverLedger()
        .importState(broken)
        .catch((e: unknown) => e)
      expect(error, message).toBeInstanceOf(LedgerError)
      expect(error, message).toMatchObject({
        kind: 'invalid',
        message: `옮길 수 없는 기록이 있어요. ${message}`,
      })
      expect(server.state).toEqual(before)
    }
  })

  it('분배는 달 순서로 넣는다', async () => {
    const local = await oldLedger()
    local.allocations.reverse()
    await serverLedger().importState(local)
    expect(server.state!.allocations.map((a) => a.from)).toEqual(['2026-10', '2026-11'])
  })
})

describe('가맹점', () => {
  const today = '2026-11-29'
  let store: MemoryStore
  let ledger: ReturnType<typeof createLedger>
  let ids: number

  beforeEach(() => {
    ids = 0
    let clock = 0
    store = new MemoryStore()
    ledger = createLedger(store, {
      now: () => new Date(Date.UTC(2026, 10, 29, 0, 0, clock++)),
      newId: () => `id-${++ids}`,
    })
  })

  const salary: TransactionInput = {
    type: 'income',
    amount: 3_500_000,
    date: '2026-09-25',
    categoryId: 'income-1',
    paymentMethod: null,
    memo: '월급',
  }

  it('새 내역의 가맹점은 앞뒤 공백을 다듬고 50자까지 남긴다. 빠지거나 빈칸이면 null', async () => {
    expect((await ledger.createTransaction({ ...lunch, merchant: '  스타벅스 강남점 ' })).merchant).toBe(
      '스타벅스 강남점',
    )
    expect((await ledger.createTransaction(lunch)).merchant).toBeNull()
    expect((await ledger.createTransaction({ ...lunch, merchant: '   ' })).merchant).toBeNull()
    expect((await ledger.createTransaction({ ...lunch, merchant: null })).merchant).toBeNull()
    expect((await ledger.createTransaction({ ...lunch, merchant: '가'.repeat(60) })).merchant).toBe(
      '가'.repeat(50),
    )
  })

  it('고칠 때 가맹점이 빠지면 그대로 두고, null이면 지우고, 글자면 바꾼다', async () => {
    const tx = await ledger.createTransaction({ ...lunch, merchant: '스타벅스' })
    // 가맹점 칸이 없는 화면(예전 화면)이 보낸 고치기
    const kept = await ledger.updateTransaction(tx.id, { ...lunch, amount: 15_000 })
    expect(kept).toMatchObject({ amount: 15_000, merchant: '스타벅스' })
    const renamed = await ledger.updateTransaction(tx.id, { ...lunch, merchant: ' 스타벅스 역삼점 ' })
    expect(renamed.merchant).toBe('스타벅스 역삼점')
    const cleared = await ledger.updateTransaction(tx.id, { ...lunch, merchant: null })
    expect(cleared.merchant).toBeNull()
    expect((await ledger.listTransactions('2026-11'))[0].merchant).toBeNull()
  })

  it('반복 항목 내용에는 가맹점을 두지 않고, 채운 회차와 예정 회차는 가맹점이 없다', async () => {
    const rule = await ledger.createRecurringRule(
      { frequency: 'monthly', endMonth: null, transaction: { ...salary, merchant: '회사' } },
      today,
    )
    expect(rule.values[0]).not.toHaveProperty('merchant')
    expect(store.state!.recurringRules[0].values[0]).not.toHaveProperty('merchant')
    const november = await ledger.listMonthEntries('2026-11', today)
    expect(november.map((e) => e.merchant)).toEqual([null])
    const december = await ledger.listMonthEntries('2026-12', today)
    expect(december).toMatchObject([{ planned: true, merchant: null }])
    // 건너뛴 예정 회차도 가맹점 없이 휴지통에 들어간다
    expect((await ledger.skipOccurrence(rule.id, '2027-01-25')).merchant).toBeNull()
  })

  it("'이 내역만'은 고치기와 같은 규칙이고, '이후 모두'는 저장된 회차의 가맹점을 바꾸지 않는다", async () => {
    const rule = await ledger.createRecurringRule(
      { frequency: 'monthly', endMonth: null, transaction: salary },
      today,
    )
    const october = await ledger.saveOccurrence(rule.id, '2026-10-25', {
      ...salary,
      date: '2026-10-25',
      merchant: ' 회사 ',
    })
    expect(october.merchant).toBe('회사')
    // 가맹점이 빠진 '이 내역만'은 그대로 둔다
    const memoOnly = await ledger.saveOccurrence(rule.id, '2026-10-25', {
      ...salary,
      date: '2026-10-25',
      memo: '월급(10월)',
    })
    expect(memoOnly).toMatchObject({ memo: '월급(10월)', merchant: '회사' })
    // 아직 저장되지 않은 예정 회차를 미리 고쳐 두면 보낸 가맹점을 쓴다
    const december = await ledger.saveOccurrence(rule.id, '2026-12-25', {
      ...salary,
      date: '2026-12-25',
      merchant: '보너스',
    })
    expect(december.merchant).toBe('보너스')
    await ledger.updateFromOccurrence(rule.id, '2026-10-25', {
      type: 'income',
      amount: 3_600_000,
      categoryId: 'income-1',
      paymentMethod: null,
      memo: '월급',
    })
    const stored = store.state!.transactions.filter((t) => t.recurringRuleId === rule.id)
    expect(stored.map((t) => [t.occurrenceDate, t.amount, t.merchant])).toEqual([
      ['2026-09-25', 3_500_000, null],
      ['2026-10-25', 3_600_000, '회사'],
      ['2026-11-25', 3_600_000, null],
      ['2026-12-25', 3_600_000, '보너스'],
    ])
    expect(store.state!.recurringRules[0].values.every((v) => !('merchant' in v))).toBe(true)
  })

  it('가맹점이 있는 내역을 반복으로 바꾸면 그 내역의 가맹점은 고치기와 같은 규칙, 반복 내용에는 없다', async () => {
    const tx = await ledger.createTransaction({ ...salary, date: '2026-11-25', merchant: '회사' })
    const input = { frequency: 'monthly' as const, endMonth: null, transaction: { ...salary, date: '2026-11-25' } }
    const rule = await ledger.makeRecurring(tx.id, input, today)
    expect(rule.values[0]).not.toHaveProperty('merchant')
    expect(store.state!.transactions.find((t) => t.id === tx.id)?.merchant).toBe('회사')

    const other = await ledger.createTransaction({ ...salary, date: '2026-11-20', merchant: '회사' })
    await ledger.makeRecurring(
      other.id,
      { ...input, transaction: { ...salary, date: '2026-11-20', merchant: null } },
      today,
    )
    expect(store.state!.transactions.find((t) => t.id === other.id)?.merchant).toBeNull()
  })
})

describe('누구 몫', () => {
  const today = '2026-11-29'
  let store: MemoryStore
  let ledger: ReturnType<typeof createLedger>
  let ids: number

  beforeEach(() => {
    ids = 0
    let clock = 0
    store = new MemoryStore()
    ledger = createLedger(store, {
      now: () => new Date(Date.UTC(2026, 10, 29, 0, 0, clock++)),
      newId: () => `id-${++ids}`,
    })
  })

  const salary: TransactionInput = {
    type: 'income',
    amount: 3_500_000,
    date: '2026-09-25',
    categoryId: 'income-1',
    paymentMethod: null,
    memo: '월급',
  }
  const content = (patch: Partial<RuleContent> = {}): RuleContent => ({
    type: 'income',
    amount: 3_500_000,
    categoryId: 'income-1',
    paymentMethod: null,
    memo: '월급',
    ...patch,
  })
  const failure = (promise: Promise<unknown>) =>
    promise.then(
      () => 'resolved',
      (e: unknown) => (e instanceof LedgerError ? { message: e.message, kind: e.kind } : e),
    )
  const OWNER_ERROR = { message: '누구 몫인지 고르세요.', kind: 'invalid' }
  const ownersOf = (ruleId: string) =>
    store
      .state!.transactions.filter((t) => t.recurringRuleId === ruleId)
      .map((t) => [t.occurrenceDate, t.owner])

  it('새 내역은 고른 몫으로 만들고, 빠지면 공용이다. 목록 밖 값은 막는다', async () => {
    expect((await ledger.createTransaction(lunch)).owner).toBe('shared')
    expect((await ledger.createTransaction({ ...lunch, owner: 'jinwoo' })).owner).toBe('jinwoo')
    expect((await ledger.createTransaction({ ...lunch, owner: 'iseo' })).owner).toBe('iseo')
    const before = copy(store.state)
    for (const bad of ['mom', '진우', '', null]) {
      expect(await failure(ledger.createTransaction({ ...lunch, owner: bad as Owner }))).toEqual(OWNER_ERROR)
    }
    expect(store.state).toEqual(before)
  })

  it('고칠 때 몫이 빠지면(예전 화면) 그대로 두고, 있으면 바꾼다', async () => {
    const tx = await ledger.createTransaction({ ...lunch, owner: 'iseo' })
    const kept = await ledger.updateTransaction(tx.id, { ...lunch, amount: 15_000 })
    expect(kept).toMatchObject({ amount: 15_000, owner: 'iseo' })
    const changed = await ledger.updateTransaction(tx.id, { ...lunch, owner: 'shared' })
    expect(changed.owner).toBe('shared')
    expect(await failure(ledger.updateTransaction(tx.id, { ...lunch, owner: 'x' as Owner }))).toEqual(OWNER_ERROR)
    expect((await ledger.listTransactions('2026-11'))[0].owner).toBe('shared')
  })

  it('반복 항목도 몫을 갖고, 채운 회차·예정 회차·건너뛴 회차는 그 몫을 따른다', async () => {
    const shared = await ledger.createRecurringRule(
      { frequency: 'monthly', endMonth: null, transaction: { ...salary, memo: '생활비' } },
      today,
    )
    expect(shared.values[0].owner).toBe('shared')
    const rule = await ledger.createRecurringRule(
      { frequency: 'monthly', endMonth: null, transaction: { ...salary, owner: 'jinwoo' } },
      today,
    )
    expect(rule.values[0]).toMatchObject({ from: '2026-09-25', owner: 'jinwoo' })
    expect(store.state!.recurringRules[1].values[0].owner).toBe('jinwoo')
    // 날짜가 지난 회차(9·10·11월)는 바로 채워진다
    expect(ownersOf(rule.id)).toEqual([
      ['2026-09-25', 'jinwoo'],
      ['2026-10-25', 'jinwoo'],
      ['2026-11-25', 'jinwoo'],
    ])
    expect(ownersOf(shared.id).every(([, owner]) => owner === 'shared')).toBe(true)
    const december = await ledger.listMonthEntries('2026-12', today)
    expect(december.find((e) => e.recurringRuleId === rule.id)).toMatchObject({ planned: true, owner: 'jinwoo' })
    expect((await ledger.skipOccurrence(rule.id, '2027-01-25')).owner).toBe('jinwoo')
    // 서버가 다음 날 채우는 회차(runRecurring)도 같다
    await ledger.runRecurring('2026-12-25')
    expect(ownersOf(rule.id).at(-1)).toEqual(['2026-12-25', 'jinwoo'])
    expect(
      await failure(
        ledger.createRecurringRule(
          { frequency: 'monthly', endMonth: null, transaction: { ...salary, owner: 'mom' as Owner } },
          today,
        ),
      ),
    ).toEqual(OWNER_ERROR)
  })

  it("'이후 모두'로 그 회차부터 몫을 바꾼다. 지난 회차는 그대로, 몫이 빠지면 그 회차의 몫을 그대로 둔다", async () => {
    const rule = await ledger.createRecurringRule(
      { frequency: 'monthly', endMonth: null, transaction: { ...salary, owner: 'jinwoo' } },
      today,
    )
    const changed = await ledger.updateFromOccurrence(rule.id, '2026-10-25', content({ owner: 'iseo' }))
    expect(changed.values.map((v) => [v.from, v.owner])).toEqual([
      ['2026-09-25', 'jinwoo'],
      ['2026-10-25', 'iseo'],
    ])
    expect(ownersOf(rule.id)).toEqual([
      ['2026-09-25', 'jinwoo'],
      ['2026-10-25', 'iseo'],
      ['2026-11-25', 'iseo'],
    ])
    expect((await ledger.listMonthEntries('2026-12', today))[0]).toMatchObject({ planned: true, owner: 'iseo' })
    // 몫 칸이 없는 예전 화면의 '이후 모두'(금액만 바꿈)는 그 회차에 쓰던 몫을 그대로 쓴다
    const amountOnly = await ledger.updateFromOccurrence(rule.id, '2026-11-25', content({ amount: 3_600_000 }))
    expect(amountOnly.values.at(-1)).toMatchObject({ from: '2026-11-25', amount: 3_600_000, owner: 'iseo' })
    expect(
      await failure(ledger.updateFromOccurrence(rule.id, '2026-11-25', content({ owner: 'x' as Owner }))),
    ).toEqual(OWNER_ERROR)
  })

  it("'이 내역만'은 그 회차의 몫만 바꾼다. 빠지면 저장된 회차는 그 몫, 예정 회차는 반복의 몫", async () => {
    const rule = await ledger.createRecurringRule(
      { frequency: 'monthly', endMonth: null, transaction: { ...salary, owner: 'jinwoo' } },
      today,
    )
    const october = await ledger.saveOccurrence(rule.id, '2026-10-25', {
      ...salary,
      date: '2026-10-25',
      owner: 'shared',
    })
    expect(october.owner).toBe('shared')
    const memoOnly = await ledger.saveOccurrence(rule.id, '2026-10-25', {
      ...salary,
      date: '2026-10-25',
      memo: '월급(10월)',
    })
    expect(memoOnly).toMatchObject({ memo: '월급(10월)', owner: 'shared' })
    // 아직 저장되지 않은 예정 회차를 몫 없이 미리 고치면 그 회차의 반복 몫(valuesAt)을 쓴다
    const december = await ledger.saveOccurrence(rule.id, '2026-12-25', { ...salary, date: '2026-12-25' })
    expect(december.owner).toBe('jinwoo')
    expect(ownersOf(rule.id)).toEqual([
      ['2026-09-25', 'jinwoo'],
      ['2026-10-25', 'shared'],
      ['2026-11-25', 'jinwoo'],
      ['2026-12-25', 'jinwoo'],
    ])
    expect(store.state!.recurringRules[0].values.map((v) => v.owner)).toEqual(['jinwoo'])
  })

  it('반복 항목 화면에서 고치면 다음 회차부터 몫이 바뀌고, 몫이 빠진 내용은 다음 회차의 몫을 그대로 둔다', async () => {
    const rule = await ledger.createRecurringRule(
      { frequency: 'monthly', endMonth: null, transaction: { ...salary, owner: 'jinwoo' } },
      today,
    )
    const updated = await ledger.updateRule(rule.id, { content: content({ owner: 'iseo' }), endMonth: null }, today)
    expect(updated.values.map((v) => [v.from, v.owner])).toEqual([
      ['2026-09-25', 'jinwoo'],
      ['2026-12-25', 'iseo'],
    ])
    expect(ownersOf(rule.id).map(([, owner]) => owner)).toEqual(['jinwoo', 'jinwoo', 'jinwoo'])
    const kept = await ledger.updateRule(rule.id, { content: content({ amount: 3_700_000 }), endMonth: null }, today)
    expect(kept.values.at(-1)).toMatchObject({ from: '2026-12-25', amount: 3_700_000, owner: 'iseo' })
  })

  it('일반 내역을 반복으로 바꾸면 몫이 반복 내용이 된다. 빠지면 그 내역의 몫을 그대로 쓴다', async () => {
    const tx = await ledger.createTransaction({ ...salary, date: '2026-11-25', owner: 'iseo' })
    const input = { frequency: 'monthly' as const, endMonth: null, transaction: { ...salary, date: '2026-11-25' } }
    const rule = await ledger.makeRecurring(tx.id, input, today)
    expect(rule.values[0].owner).toBe('iseo')
    expect(store.state!.transactions.find((t) => t.id === tx.id)?.owner).toBe('iseo')
    expect((await ledger.listMonthEntries('2026-12', today))[0]).toMatchObject({ planned: true, owner: 'iseo' })

    const other = await ledger.createTransaction({ ...salary, date: '2026-11-20' })
    const picked = await ledger.makeRecurring(
      other.id,
      { ...input, transaction: { ...salary, date: '2026-11-20', owner: 'jinwoo' } },
      today,
    )
    expect(picked.values[0].owner).toBe('jinwoo')
    expect(store.state!.transactions.find((t) => t.id === other.id)?.owner).toBe('jinwoo')
  })

  it('붙여넣기 한 번에 저장은 초안마다 고른 몫으로 만들고, 빠지면 공용이다', async () => {
    const created = await ledger.applyDrafts({
      create: [
        { ...lunch, owner: 'jinwoo' },
        { ...lunch, amount: 5_000 },
      ],
      trash: [],
      reduce: [],
    })
    expect(created.map((t) => t.owner)).toEqual(['jinwoo', 'shared'])
    const before = copy(store.state)
    expect(
      await failure(
        ledger.applyDrafts({ create: [lunch, { ...lunch, owner: 'x' as Owner }], trash: [], reduce: [] }),
      ),
    ).toEqual(OWNER_ERROR)
    expect(store.state).toEqual(before)
  })
})

describe('지출 1건 합계 제외', () => {
  const today = '2026-11-29'
  let store: MemoryStore
  let ledger: ReturnType<typeof createLedger>
  let ids: number

  beforeEach(() => {
    ids = 0
    let clock = 0
    store = new MemoryStore()
    ledger = createLedger(store, {
      now: () => new Date(Date.UTC(2026, 10, 29, 0, 0, clock++)),
      newId: () => `id-${++ids}`,
    })
  })

  const salary: TransactionInput = {
    type: 'income',
    amount: 3_500_000,
    date: '2026-11-25',
    categoryId: 'income-1',
    paymentMethod: null,
    memo: '월급',
  }
  /** 대신 내 주고 돌려받는 월세(식비 분류지만 우리 지출이 아님) */
  const rent: TransactionInput = {
    type: 'expense',
    amount: 500_000,
    date: '2026-09-25',
    categoryId: 'expense-1',
    paymentMethod: null,
    memo: '대신 낸 월세',
  }
  const content = (patch: Partial<RuleContent> = {}): RuleContent => ({
    type: 'expense',
    amount: 500_000,
    categoryId: 'expense-1',
    paymentMethod: null,
    memo: '대신 낸 월세',
    ...patch,
  })
  const failure = (promise: Promise<unknown>) =>
    promise.then(
      () => 'resolved',
      (e: unknown) => (e instanceof LedgerError ? { message: e.message, kind: e.kind } : e),
    )
  const EXCLUDE_ERROR = { message: '지출 합계에 넣을지 확인하세요.', kind: 'invalid' }
  /** 그 반복의 저장된 회차(휴지통 포함) → 합계 제외 */
  const excludedOf = (ruleId: string) =>
    Object.fromEntries(
      store
        .state!.transactions.filter((t) => t.recurringRuleId === ruleId)
        .map((t) => [t.occurrenceDate, t.excludeFromTotal]),
    )

  it('새 내역은 고른 값으로 만들고 빠지면 false. 수입은 늘 false, boolean이 아니면 막는다', async () => {
    expect((await ledger.createTransaction(lunch)).excludeFromTotal).toBe(false)
    expect((await ledger.createTransaction({ ...lunch, excludeFromTotal: true })).excludeFromTotal).toBe(true)
    expect((await ledger.createTransaction({ ...salary, excludeFromTotal: true })).excludeFromTotal).toBe(false)
    const before = copy(store.state)
    for (const bad of ['yes', 1, null]) {
      expect(await failure(ledger.createTransaction({ ...lunch, excludeFromTotal: bad as unknown as boolean }))).toEqual(
        EXCLUDE_ERROR,
      )
    }
    expect(store.state).toEqual(before)
  })

  it('고칠 때 빠지면(예전 화면) 그대로 두고, 있으면 바꾼다. 수입으로 바꾸면 꺼진다', async () => {
    const tx = await ledger.createTransaction({ ...lunch, excludeFromTotal: true })
    expect(await ledger.updateTransaction(tx.id, { ...lunch, amount: 15_000 })).toMatchObject({
      amount: 15_000,
      excludeFromTotal: true,
    })
    expect((await ledger.updateTransaction(tx.id, { ...lunch, excludeFromTotal: false })).excludeFromTotal).toBe(false)
    await ledger.updateTransaction(tx.id, { ...lunch, excludeFromTotal: true })
    expect((await ledger.updateTransaction(tx.id, { ...salary, date: lunch.date })).excludeFromTotal).toBe(false)
  })

  it('반복 항목 내용에도 들어가고, 채운·예정·건너뛴 회차가 따른다', async () => {
    const rule = await ledger.createRecurringRule(
      { frequency: 'monthly', endMonth: null, transaction: { ...rent, excludeFromTotal: true } },
      today,
    )
    expect(rule.values[0]).toMatchObject({ from: '2026-09-25', excludeFromTotal: true })
    expect(excludedOf(rule.id)).toEqual({ '2026-09-25': true, '2026-10-25': true, '2026-11-25': true })
    expect((await ledger.listMonthEntries('2026-12', today))[0]).toMatchObject({ planned: true, excludeFromTotal: true })
    expect((await ledger.skipOccurrence(rule.id, '2027-01-25')).excludeFromTotal).toBe(true)
    await ledger.runRecurring('2026-12-25')
    expect(excludedOf(rule.id)['2026-12-25']).toBe(true)
  })

  it("'이 내역만'은 그 회차만 바꾸고, 빠지면 저장된 회차는 그 값·예정 회차는 반복의 값", async () => {
    const rule = await ledger.createRecurringRule(
      { frequency: 'monthly', endMonth: null, transaction: { ...rent, excludeFromTotal: true } },
      today,
    )
    const october = { ...rent, date: '2026-10-25' }
    expect((await ledger.saveOccurrence(rule.id, '2026-10-25', { ...october, excludeFromTotal: false })).excludeFromTotal).toBe(
      false,
    )
    expect((await ledger.saveOccurrence(rule.id, '2026-10-25', { ...october, memo: '10월' })).excludeFromTotal).toBe(false)
    expect((await ledger.saveOccurrence(rule.id, '2026-12-25', { ...rent, date: '2026-12-25' })).excludeFromTotal).toBe(true)
    expect(store.state!.recurringRules[0].values.map((v) => v.excludeFromTotal)).toEqual([true])
  })

  it("'이후 모두'·반복 고치기로 그 회차부터 바꾼다. 지난 회차는 그대로, 빠지면 그 회차의 값을 그대로 둔다", async () => {
    const rule = await ledger.createRecurringRule(
      { frequency: 'monthly', endMonth: null, transaction: { ...rent, excludeFromTotal: true } },
      today,
    )
    const changed = await ledger.updateFromOccurrence(rule.id, '2026-10-25', content({ excludeFromTotal: false }))
    expect(changed.values.map((v) => [v.from, v.excludeFromTotal])).toEqual([
      ['2026-09-25', true],
      ['2026-10-25', false],
    ])
    expect(excludedOf(rule.id)).toEqual({ '2026-09-25': true, '2026-10-25': false, '2026-11-25': false })
    const amountOnly = await ledger.updateFromOccurrence(rule.id, '2026-11-25', content({ amount: 600_000 }))
    expect(amountOnly.values.at(-1)).toMatchObject({ from: '2026-11-25', amount: 600_000, excludeFromTotal: false })
    const updated = await ledger.updateRule(rule.id, { content: content({ excludeFromTotal: true }), endMonth: null }, today)
    expect(updated.values.at(-1)).toMatchObject({ from: '2026-12-25', excludeFromTotal: true })
    expect((await ledger.listMonthEntries('2026-12', today))[0]).toMatchObject({ planned: true, excludeFromTotal: true })
    expect(
      await failure(ledger.updateFromOccurrence(rule.id, '2026-12-25', content({ excludeFromTotal: 'x' as unknown as boolean }))),
    ).toEqual(EXCLUDE_ERROR)
  })

  it('일반 내역을 반복으로 바꾸면 값이 반복 내용이 된다. 빠지면 그 내역의 값을 쓴다', async () => {
    const tx = await ledger.createTransaction({ ...rent, date: '2026-11-25', excludeFromTotal: true })
    const input = { frequency: 'monthly' as const, endMonth: null, transaction: { ...rent, date: '2026-11-25' } }
    const rule = await ledger.makeRecurring(tx.id, input, today)
    expect(rule.values[0].excludeFromTotal).toBe(true)
    expect(store.state!.transactions.find((t) => t.id === tx.id)?.excludeFromTotal).toBe(true)
    expect((await ledger.listMonthEntries('2026-12', today))[0]).toMatchObject({ planned: true, excludeFromTotal: true })
  })

  it('붙여넣기 한 번에 저장은 초안마다 값을 담고, 빠지면 false', async () => {
    const created = await ledger.applyDrafts({ create: [{ ...lunch, excludeFromTotal: true }, lunch], trash: [], reduce: [] })
    expect(created.map((t) => t.excludeFromTotal)).toEqual([true, false])
  })

  it('최근 달 합계는 지출 1건 합계 제외를 지출에서 빼고 합계 제외 지출로 센다', async () => {
    await ledger.createTransaction({ ...lunch, date: '2026-11-10' })
    await ledger.createTransaction({ ...lunch, date: '2026-11-11', excludeFromTotal: true })
    expect(await ledger.monthTotals('2026-11', 1, today)).toEqual([
      { month: '2026-11', income: 0, expense: 12_000, excludedExpense: 12_000 },
    ])
  })
})

describe('붙여넣기 초안 맞춰 보기(lookupDrafts)', () => {
  let store: MemoryStore
  let ledger: ReturnType<typeof createLedger>
  let ids: number

  beforeEach(() => {
    ids = 0
    let clock = 0
    store = new MemoryStore()
    ledger = createLedger(store, {
      now: () => new Date(Date.UTC(2026, 11, 4, 0, 0, clock++)),
      newId: () => `id-${++ids}`,
    })
  })

  const add = (input: Partial<TransactionInput>) =>
    ledger.createTransaction({ ...lunch, paymentMethod: null, memo: null, ...input })
  const draft = (over: Partial<DraftQuery> = {}): DraftQuery => ({
    type: 'expense',
    amount: 12_000,
    date: '2026-12-03',
    merchant: '스타벅스',
    cancel: false,
    ...over,
  })
  const failure = (promise: Promise<unknown>) =>
    promise.then(
      () => 'resolved',
      (e: unknown) => (e instanceof LedgerError ? { message: e.message, kind: e.kind } : e),
    )

  it('같은 가맹점(앞뒤·여러 칸 공백, 대소문자 무시)·같은 유형의 살아 있는 내역 중 가장 최근 것의 분류를 추천한다', async () => {
    await add({ date: '2026-11-01', merchant: '스타벅스', categoryId: 'expense-1' })
    // 거래일이 같으면 나중에 저장한 것
    await add({ date: '2026-11-20', merchant: ' 스타벅스 ', categoryId: 'expense-3' })
    await add({ date: '2026-11-20', merchant: 'STARBUCKS  강남', categoryId: 'expense-4' })
    await add({ date: '2026-11-20', merchant: '스타벅스', categoryId: 'expense-2' })
    // 더 최근이지만 휴지통·다른 유형·다른 가맹점·가맹점 없음은 보지 않는다
    const trashed = await add({ date: '2026-11-30', merchant: '스타벅스', categoryId: 'expense-5' })
    await ledger.deleteTransaction(trashed.id)
    await add({ date: '2026-12-01', merchant: '스타벅스', type: 'income', categoryId: 'income-2' })
    await add({ date: '2026-12-01', merchant: '스타벅스 역삼', categoryId: 'expense-6' })
    await add({ date: '2026-12-02', merchant: null, categoryId: 'expense-7' })
    const [same, spaced, income, unknown, none] = await ledger.lookupDrafts([
      draft(),
      draft({ merchant: 'starbucks 강남' }),
      draft({ type: 'income' }),
      draft({ merchant: '처음 가는 곳' }),
      draft({ merchant: null }),
    ])
    expect(same.suggestedCategoryId).toBe('expense-2')
    expect(spaced.suggestedCategoryId).toBe('expense-4')
    expect(income.suggestedCategoryId).toBe('income-2')
    expect(unknown.suggestedCategoryId).toBeNull()
    // 가맹점이 없으면 추천하지 않는다
    expect(none.suggestedCategoryId).toBeNull()
  })

  it('같은 날짜·금액·유형·가맹점의 살아 있는 내역을 중복으로 알려 준다(취소 문자는 보지 않는다)', async () => {
    const twin = await add({ date: '2026-12-03', amount: 12_000, merchant: ' 스타벅스' })
    await add({ date: '2026-12-02', amount: 12_000, merchant: '스타벅스' })
    await add({ date: '2026-12-03', amount: 12_500, merchant: '스타벅스' })
    await add({ date: '2026-12-03', amount: 12_000, merchant: '이디야' })
    const trashed = await add({ date: '2026-12-03', amount: 12_000, merchant: '스타벅스' })
    await ledger.deleteTransaction(trashed.id)
    const manual = await add({ date: '2026-12-03', amount: 4_500, merchant: null })
    const [dup, cancel, other, noMerchant] = await ledger.lookupDrafts([
      draft(),
      draft({ cancel: true }),
      draft({ type: 'income' }),
      draft({ amount: 4_500, merchant: null }),
    ])
    expect(dup.duplicates).toEqual([twin])
    expect(cancel.duplicates).toEqual([])
    expect(other.duplicates).toEqual([])
    // 가맹점을 못 찾은 초안은 가맹점이 없는 내역과 견준다
    expect(noMerchant.duplicates).toEqual([manual])
    expect(dup.original).toBeNull()
  })

  it('취소 문자: 같은 가맹점 지출 중 취소일 이하·31일 안에서 금액이 같은 가장 최근 것을 휴지통으로 제안한다', async () => {
    await add({ date: '2026-11-25', amount: 12_000, merchant: '스타벅스' })
    const latest = await add({ date: '2026-12-01', amount: 12_000, merchant: '스타벅스' })
    // 취소일보다 뒤, 휴지통, 수입, 다른 가맹점은 보지 않는다
    await add({ date: '2026-12-04', amount: 12_000, merchant: '스타벅스' })
    const trashed = await add({ date: '2026-12-02', amount: 12_000, merchant: '스타벅스' })
    await ledger.deleteTransaction(trashed.id)
    await add({ date: '2026-12-02', amount: 12_000, merchant: '스타벅스', type: 'income', categoryId: 'income-1' })
    await add({ date: '2026-12-02', amount: 12_000, merchant: '이디야' })
    const [result] = await ledger.lookupDrafts([draft({ cancel: true })])
    expect(result.original).toEqual({ action: 'trash', transaction: latest })
    expect(result.duplicates).toEqual([])
  })

  it('금액이 같은 것이 없으면 금액이 더 큰 가장 최근 것을 줄이자고(부분 취소), 둘 다 없으면 null', async () => {
    await add({ date: '2026-11-20', amount: 20_000, merchant: '스타벅스' })
    const bigger = await add({ date: '2026-11-28', amount: 15_000, merchant: '스타벅스' })
    await add({ date: '2026-11-30', amount: 3_000, merchant: '스타벅스' })
    const [partial, none, noMerchant] = await ledger.lookupDrafts([
      draft({ amount: 4_000, cancel: true }),
      draft({ amount: 30_000, cancel: true }),
      draft({ amount: 4_000, merchant: null, cancel: true }),
    ])
    expect(partial.original).toEqual({ action: 'reduce', transaction: bigger, newAmount: 11_000 })
    expect(none.original).toBeNull()
    // 가맹점이 없는 취소 문자는 원래 내역을 찾지 않는다(엉뚱한 내역을 지우지 않게)
    expect(noMerchant.original).toBeNull()
  })

  it('원래 내역은 취소일과 그 전 31일 사이에서만 찾는다', async () => {
    await add({ date: '2026-11-01', amount: 12_000, merchant: '스타벅스' })
    const [tooOld] = await ledger.lookupDrafts([draft({ date: '2026-12-03', cancel: true })])
    expect(tooOld.original).toBeNull()
    const edge = await add({ date: '2026-11-02', amount: 12_000, merchant: '스타벅스' })
    const [inRange] = await ledger.lookupDrafts([draft({ date: '2026-12-03', cancel: true })])
    expect(inRange.original).toEqual({ action: 'trash', transaction: edge })
  })

  it('초안 순서대로 답하고 장부는 바꾸지 않는다', async () => {
    await add({ merchant: '스타벅스', categoryId: 'expense-2' })
    const before = copy(store.state)
    const result = await ledger.lookupDrafts([draft({ merchant: '없는 곳' }), draft()])
    expect(result.map((r) => r.suggestedCategoryId)).toEqual([null, 'expense-2'])
    expect(store.state).toEqual(before)
  })

  it('초안이 없거나 50건을 넘거나 모양이 틀리면 invalid(거래 입력과 같은 문구)', async () => {
    expect(await failure(ledger.lookupDrafts([]))).toEqual({ message: '맞춰 볼 내역이 없어요.', kind: 'invalid' })
    expect(await failure(ledger.lookupDrafts(Array.from({ length: 51 }, () => draft())))).toEqual({
      message: '한 번에 50건까지 할 수 있어요.',
      kind: 'invalid',
    })
    expect(await failure(ledger.lookupDrafts(Array.from({ length: 50 }, () => draft())))).toBe('resolved')
    for (const [bad, message] of [
      [{ amount: 0 }, '금액을 1원 이상 정수로 입력하세요.'],
      [{ amount: 1.5 }, '금액을 1원 이상 정수로 입력하세요.'],
      [{ date: '2026-02-30' }, '날짜를 확인하세요.'],
      [{ type: 'transfer' }, '수입인지 지출인지 고르세요.'],
    ] as const) {
      expect(await failure(ledger.lookupDrafts([draft(), draft(bad as Partial<DraftQuery>)]))).toEqual({
        message,
        kind: 'invalid',
      })
    }
  })
})

describe('붙여넣기 초안 한 번에 저장(applyDrafts)', () => {
  let store: MemoryStore
  let ledger: ReturnType<typeof createLedger>
  let ids: number

  beforeEach(() => {
    ids = 0
    let clock = 0
    store = new MemoryStore()
    ledger = createLedger(store, {
      now: () => new Date(Date.UTC(2026, 11, 4, 0, 0, clock++)),
      newId: () => `id-${++ids}`,
    })
  })

  const coffee: TransactionInput = {
    type: 'expense',
    amount: 4_500,
    date: '2026-12-03',
    categoryId: 'expense-2',
    paymentMethod: ' 신한카드 ',
    memo: null,
    merchant: ' 스타벅스 ',
  }
  const failure = (promise: Promise<unknown>) =>
    promise.then(
      () => 'resolved',
      (e: unknown) => (e instanceof LedgerError ? { message: e.message, kind: e.kind } : e),
    )

  it('새 내역 만들기·원래 내역 휴지통·금액 줄이기를 한 번에 하고 만든 내역을 돌려준다', async () => {
    const toTrash = await ledger.createTransaction({ ...coffee, amount: 12_000, date: '2026-12-01' })
    const toReduce = await ledger.createTransaction({ ...coffee, amount: 15_000, date: '2026-11-28' })
    const created = await ledger.applyDrafts({
      create: [coffee, { ...coffee, type: 'income', categoryId: 'income-1', amount: 3_000_000, merchant: null }],
      trash: [toTrash.id],
      reduce: [{ id: toReduce.id, newAmount: 11_000 }],
    })
    expect(created).toHaveLength(2)
    expect(created[0]).toMatchObject({
      id: 'id-3',
      amount: 4_500,
      merchant: '스타벅스',
      paymentMethod: '신한카드',
      recurringRuleId: null,
      deletedAt: null,
    })
    expect(created[1]).toMatchObject({ type: 'income', merchant: null })
    const all = store.state!.transactions
    const byId = (id: string) => all.find((t) => t.id === id)!
    expect(byId(toTrash.id).deletedAt).toBe(created[0].createdAt)
    expect(byId(toTrash.id).amount).toBe(12_000)
    expect(byId(toReduce.id)).toMatchObject({ amount: 11_000, deletedAt: null, updatedAt: created[0].createdAt })
    expect(byId(toReduce.id).createdAt).toBe(toReduce.createdAt)
    expect(await ledger.listTrash()).toEqual([byId(toTrash.id)])
  })

  it('하나라도 틀리면 아무것도 바꾸지 않는다', async () => {
    const original = await ledger.createTransaction({ ...coffee, amount: 12_000 })
    const trashed = await ledger.createTransaction(coffee)
    await ledger.deleteTransaction(trashed.id)
    const before = copy(store.state)
    const cases: [Parameters<typeof ledger.applyDrafts>[0], { message: string; kind: string }][] = [
      [{ create: [coffee, { ...coffee, categoryId: 'income-1' }], trash: [original.id], reduce: [] }, { message: '카테고리를 고르세요.', kind: 'invalid' }],
      [{ create: [{ ...coffee, amount: 0 }], trash: [], reduce: [] }, { message: '금액을 1원 이상 정수로 입력하세요.', kind: 'invalid' }],
      [{ create: [coffee], trash: ['nope'], reduce: [] }, { message: '없는 내역입니다.', kind: 'not_found' }],
      [{ create: [coffee], trash: [], reduce: [{ id: 'nope', newAmount: 1 }] }, { message: '없는 내역입니다.', kind: 'not_found' }],
      [{ create: [coffee], trash: [], reduce: [{ id: trashed.id, newAmount: 1 }] }, { message: '이미 지워진 내역입니다.', kind: 'invalid' }],
      [{ create: [coffee], trash: [], reduce: [{ id: original.id, newAmount: 0 }] }, { message: '금액을 1원 이상 정수로 입력하세요.', kind: 'invalid' }],
      [{ create: [coffee], trash: [], reduce: [{ id: original.id, newAmount: 12_001 }] }, { message: '원래 내역이 바뀌었어요. 다시 해석해 주세요.', kind: 'invalid' }],
      [{ create: [], trash: [original.id], reduce: [{ id: original.id, newAmount: 1 }] }, { message: '같은 내역을 두 번 고를 수 없어요.', kind: 'invalid' }],
      [{ create: [], trash: [], reduce: [{ id: original.id, newAmount: 2 }, { id: original.id, newAmount: 1 }] }, { message: '같은 내역을 두 번 고를 수 없어요.', kind: 'invalid' }],
      [{ create: [], trash: [], reduce: [] }, { message: '저장할 내역을 고르세요.', kind: 'invalid' }],
      [{ create: Array.from({ length: 51 }, () => coffee), trash: [], reduce: [] }, { message: '한 번에 50건까지 할 수 있어요.', kind: 'invalid' }],
    ]
    for (const [input, expected] of cases) {
      expect(await failure(ledger.applyDrafts(input)), expected.message).toEqual(expected)
      expect(store.state).toEqual(before)
    }
  })

  it('이미 휴지통인 원래 내역은 그대로 두고, 같은 금액으로 줄이기는 아무것도 바꾸지 않는다(두 기기가 같은 취소 문자를 붙여넣어도)', async () => {
    const original = await ledger.createTransaction({ ...coffee, amount: 12_000 })
    const reduced = await ledger.createTransaction({ ...coffee, amount: 8_000 })
    await ledger.deleteTransaction(original.id)
    const before = copy(store.state!.transactions)
    await ledger.applyDrafts({
      create: [],
      trash: [original.id, original.id],
      reduce: [{ id: reduced.id, newAmount: 8_000 }],
    })
    expect(store.state!.transactions).toEqual(before)
  })

  it('계산한 예정 회차 id는 휴지통으로 보낼 수 없다(not_found)', async () => {
    expect(
      await failure(ledger.applyDrafts({ create: [], trash: ['rule:id-9:2026-12-25'], reduce: [] })),
    ).toEqual({ message: '없는 내역입니다.', kind: 'not_found' })
  })
})

describe('검색', () => {
  const today = '2026-11-29'
  let ledger: ReturnType<typeof createLedger>
  let ids: number

  beforeEach(() => {
    ids = 0
    // 부를 때마다 1초씩 간다(같은 날 내역의 적은 순서가 갈리게)
    let clock = 0
    ledger = createLedger(new MemoryStore(), {
      now: () => new Date(Date.UTC(2026, 10, 29, 0, 0, clock++)),
      newId: () => `id-${++ids}`,
    })
  })

  const add = (input: Partial<TransactionInput>) =>
    ledger.createTransaction({ ...lunch, paymentMethod: null, memo: null, ...input })
  const found = async (query: string) => (await ledger.searchEntries(query, today)).items.map((e) => e.id)
  const failure = (promise: Promise<unknown>) =>
    promise.then(
      () => 'resolved',
      (e: unknown) => (e instanceof LedgerError ? { message: e.message, kind: e.kind } : e),
    )

  it('메모·결제수단·분류 이름에 검색어가 들어 있는 살아 있는 내역을 모든 달에서 찾는다', async () => {
    const insurance = await ledger.createCategory({ type: 'expense', name: '보험료' })
    const byMemo = await add({ date: '2025-03-02', memo: '자동차 보험 갱신' })
    const byPayment = await add({ date: '2026-10-11', paymentMethod: '보험사 카드' })
    const byCategory = await add({ date: '2026-06-30', categoryId: insurance.id })
    await add({ date: '2026-11-28', memo: '점심' })
    const result = await ledger.searchEntries('보험', today)
    expect(result).toEqual({
      items: [
        { ...byPayment, planned: false },
        { ...byCategory, planned: false },
        { ...byMemo, planned: false },
      ],
      total: 3,
    })
  })

  it('가맹점에 검색어가 들어 있는 내역도 찾는다', async () => {
    const coffee = await add({ date: '2026-11-03', merchant: '스타벅스 강남점' })
    await add({ date: '2026-11-04', memo: '점심' })
    const both = await add({ date: '2026-11-05', merchant: 'STARBUCKS', memo: '스타벅스 쿠폰' })
    expect(await found('스타벅스')).toEqual([both.id, coffee.id])
    expect(await found('starbucks')).toEqual([both.id])
    expect(await found('강남점')).toEqual([coffee.id])
  })

  it('대소문자와 검색어 앞뒤 공백은 무시한다', async () => {
    const netflix = await add({ memo: 'Netflix 구독' })
    const kb = await add({ paymentMethod: 'KB국민카드' })
    expect(await found('  NETFLIX ')).toEqual([netflix.id])
    expect(await found('netflix 구독')).toEqual([netflix.id])
    expect(await found('kb')).toEqual([kb.id])
    // 가운데 공백은 그대로 본다
    expect(await found('netflix  구독')).toEqual([])
  })

  it('검색어가 숫자(쉼표 허용)면 금액이 같은 내역도 찾는다', async () => {
    const exact = await add({ date: '2026-11-01', amount: 12_000 })
    await add({ date: '2026-11-02', amount: 120_000 })
    const coupon = await add({ date: '2026-11-03', amount: 5_000, memo: '쿠폰 12000' })
    const income = await add({
      date: '2026-10-25',
      type: 'income',
      categoryId: 'income-1',
      amount: 12_000,
    })
    expect(await found('12,000')).toEqual([exact.id, income.id])
    expect(await found('12000')).toEqual([coupon.id, exact.id, income.id])
    expect(await found(' 1,2,000 ')).toEqual([exact.id, income.id])
    // 숫자가 아닌 글자가 섞이면 글자로만 찾는다
    expect(await found('12000원')).toEqual([])
    expect(await found(',')).toEqual([])
  })

  it('거래일이 늦은 순서, 같은 날은 나중에 적은 것이 위', async () => {
    const early = await add({ date: '2026-11-20', memo: '커피' })
    const lateFirst = await add({ date: '2026-11-28', memo: '커피' })
    const old = await add({ date: '2025-12-31', memo: '커피' })
    const lateSecond = await add({ date: '2026-11-28', memo: '커피' })
    expect(await found('커피')).toEqual([lateSecond.id, lateFirst.id, early.id, old.id])
  })

  it('휴지통 내역은 찾지 않는다', async () => {
    const kept = await add({ memo: '택시' })
    const trashed = await add({ memo: '택시' })
    await ledger.deleteTransaction(trashed.id)
    expect(await ledger.searchEntries('택시', today)).toEqual({
      items: [{ ...kept, planned: false }],
      total: 1,
    })
  })

  it('결과는 최대 200건(최근 것부터)이고 전체 건수를 따로 준다', async () => {
    for (let day = 1; day <= 205; day++) {
      const date = new Date(Date.UTC(2026, 0, day)).toISOString().slice(0, 10)
      await add({ date, memo: '장보기' })
    }
    const { items, total } = await ledger.searchEntries('장보기', today)
    expect(total).toBe(205)
    expect(items).toHaveLength(200)
    expect(items[0].date).toBe('2026-07-24')
    expect(items[199].date).toBe('2026-01-06')
  })

  it('예정 표시는 월 목록과 같은 규칙이고, 계산한 예정 회차(저장 안 된 것)는 찾지 않는다', async () => {
    const salary: TransactionInput = {
      type: 'income',
      amount: 3_500_000,
      date: '2026-09-25',
      categoryId: 'income-1',
      paymentMethod: null,
      memo: '월급',
    }
    const rule = await ledger.createRecurringRule(
      { frequency: 'monthly', endMonth: null, transaction: salary },
      today,
    )
    // 12월 회차는 '이 내역만'으로 미리 고쳐 저장해 둔 예정 회차
    await ledger.saveOccurrence(rule.id, '2026-12-25', { ...salary, date: '2026-12-25', memo: '월급(보너스)' })
    const { items, total } = await ledger.searchEntries('월급', today)
    expect(total).toBe(4)
    expect(items.map((e) => [e.date, e.planned])).toEqual([
      ['2026-12-25', true],
      ['2026-11-25', false],
      ['2026-10-25', false],
      ['2026-09-25', false],
    ])
    expect(items.some((e) => isVirtualEntry(e))).toBe(false)
    // 월 목록과 같은 판정
    const [december] = await ledger.listMonthEntries('2026-12', today)
    expect(items[0]).toEqual(december)
  })

  it('반복 항목이 지워져 연결만 남은 내역도 날짜가 미래면 예정이다', async () => {
    const rule = await ledger.createRecurringRule(
      {
        frequency: 'monthly',
        endMonth: '2026-12',
        transaction: { ...lunch, date: '2026-11-10', memo: '학원비' },
      },
      today,
    )
    // 12월 회차를 미리 저장해 두고(예정), 반복을 끝낸 뒤 목록에서 지운다
    await ledger.saveOccurrence(rule.id, '2026-12-10', { ...lunch, date: '2026-12-10', memo: '학원비' })
    const plannedOf = async () =>
      (await ledger.searchEntries('학원비', today)).items.map((e) => [e.date, e.planned])
    expect(await plannedOf()).toEqual([
      ['2026-12-10', true],
      ['2026-11-10', false],
    ])
    await ledger.removeRule(rule.id, '2026-12-31')
    expect(await plannedOf()).toEqual([
      ['2026-12-10', true],
      ['2026-11-10', false],
    ])
  })

  it('검색어는 앞뒤 공백을 뺀 1~50자. 아니면 invalid', async () => {
    const empty = { message: '검색어를 입력하세요.', kind: 'invalid' }
    expect(await failure(ledger.searchEntries('', today))).toEqual(empty)
    expect(await failure(ledger.searchEntries('   ', today))).toEqual(empty)
    expect(await failure(ledger.searchEntries('가'.repeat(51), today))).toEqual({
      message: '검색어는 50자까지 쓸 수 있어요.',
      kind: 'invalid',
    })
    expect(await failure(ledger.searchEntries(` ${'가'.repeat(50)} `, today))).toBe('resolved')
    // 글자 수는 코드 포인트로 센다(이모지 하나는 한 글자)
    expect(await failure(ledger.searchEntries('🍜'.repeat(50), today))).toBe('resolved')
  })
})

describe('최근 달 합계(monthTotals)', () => {
  let ledger: ReturnType<typeof createLedger>

  beforeEach(() => {
    let ids = 0
    ledger = createLedger(new MemoryStore(), { newId: () => `id-${++ids}` })
  })

  const add = (input: Partial<TransactionInput>) =>
    ledger.createTransaction({ ...lunch, paymentMethod: null, memo: null, ...input })
  const zero = (month: string) => ({ month, income: 0, expense: 0, excludedExpense: 0 })

  it('끝 달과 그 앞 달들을 오래된 달부터 준다. 해를 넘겨도 달이 이어지고, 기록이 없는 달은 0', async () => {
    await add({ date: '2026-08-31', amount: 9_999 }) // 창 밖(앞)
    await add({ date: '2026-09-01', amount: 10_000 })
    await add({ date: '2026-09-30', type: 'income', categoryId: 'income-1', amount: 3_000_000 })
    await add({ date: '2026-12-31', amount: 20_000 })
    await add({ date: '2027-01-01', amount: 30_000 })
    await add({ date: '2027-02-28', amount: 40_000 })
    await add({ date: '2027-03-01', amount: 9_999 }) // 창 밖(뒤)
    expect(await ledger.monthTotals('2027-02', 6, '2027-02-28')).toEqual([
      { month: '2026-09', income: 3_000_000, expense: 10_000, excludedExpense: 0 },
      zero('2026-10'),
      zero('2026-11'),
      { month: '2026-12', income: 0, expense: 20_000, excludedExpense: 0 },
      { month: '2027-01', income: 0, expense: 30_000, excludedExpense: 0 },
      { month: '2027-02', income: 0, expense: 40_000, excludedExpense: 0 },
    ])
    expect((await ledger.monthTotals('2027-01', 3, '2027-02-28')).map((t) => t.month)).toEqual([
      '2026-11',
      '2026-12',
      '2027-01',
    ])
  })

  it('월 요약과 같은 규칙: 합계 제외 분류는 따로, 휴지통과 예정(날짜가 오기 전의 반복 회차)은 세지 않는다', async () => {
    const today = '2026-11-29'
    await add({ date: '2026-11-03', amount: 12_000 })
    await add({ date: '2026-11-05', categoryId: 'expense-12', amount: 500_000 }) // 저축(합계 제외)
    await add({ date: '2026-11-07', type: 'income', categoryId: 'income-1', amount: 3_500_000 })
    const trashed = await add({ date: '2026-11-10', amount: 70_000 })
    await ledger.deleteTransaction(trashed.id)
    // 매월 30일 통신비: 9·10월은 기록, 11월 30일은 오늘 뒤라 예정. 11월 회차를 '이 내역만'으로 미리 저장해 둬도 예정이다
    const phone = await ledger.createRecurringRule(
      {
        frequency: 'monthly',
        endMonth: '2026-12',
        transaction: { ...lunch, date: '2026-09-30', categoryId: 'expense-6', amount: 55_000 },
      },
      today,
    )
    await ledger.saveOccurrence(phone.id, '2026-11-30', {
      ...lunch,
      date: '2026-11-30',
      categoryId: 'expense-6',
      amount: 60_000,
    })

    const totals = await ledger.monthTotals('2026-12', 4, today)
    expect(totals).toEqual([
      { month: '2026-09', income: 0, expense: 55_000, excludedExpense: 0 },
      { month: '2026-10', income: 0, expense: 55_000, excludedExpense: 0 },
      { month: '2026-11', income: 3_500_000, expense: 12_000, excludedExpense: 500_000 },
      zero('2026-12'), // 앞으로의 달은 예정만 있어 0
    ])
    // 월 목록에서 예정을 빼고 summarize한 것과 같다
    const categories = new Map((await ledger.listCategories()).map((c) => [c.id, c]))
    for (const { month, ...sums } of totals) {
      const recorded = (await ledger.listMonthEntries(month, today)).filter((e) => !e.planned)
      const { remaining: _remaining, ...expected } = summarize(recorded, categories)
      expect(sums).toEqual(expected)
    }
  })

  it('반복 항목이 지워져 연결만 남은 내역도 날짜가 오기 전에는 세지 않는다(예정 표시 규칙과 같다)', async () => {
    const today = '2026-11-29'
    const rule = await ledger.createRecurringRule(
      {
        frequency: 'monthly',
        endMonth: '2026-12',
        transaction: { ...lunch, date: '2026-11-10', amount: 300_000, memo: '학원비' },
      },
      today,
    )
    await ledger.saveOccurrence(rule.id, '2026-12-10', { ...lunch, date: '2026-12-10', amount: 300_000 })
    expect((await ledger.monthTotals('2026-12', 1, today))[0].expense).toBe(0)
    await ledger.removeRule(rule.id, '2026-12-31')
    expect((await ledger.monthTotals('2026-12', 1, today))[0].expense).toBe(0)
    expect((await ledger.monthTotals('2026-12', 1, '2026-12-10'))[0].expense).toBe(300_000)
  })
})

describe('사람 목록', () => {
  const today = '2026-12-15'
  let store: MemoryStore
  let ledger: ReturnType<typeof createLedger>
  beforeEach(() => {
    store = new MemoryStore()
    ledger = createLedger(store)
  })
  const names = async () => (await ledger.listPeople()).map((p) => p.name)

  it('새 장부는 나 한 명으로 시작한다', () => {
    expect(freshLedgerState(categoryId).people).toEqual([{ id: 'me', name: '나', sortOrder: 0, hiddenMonth: null }])
  })

  it('더한 사람은 맨 뒤에 붙고, 그 사람 몫으로 기록할 수 있다', async () => {
    const kid = await ledger.createPerson({ name: ' 하루 ' })
    expect(await names()).toEqual(['진우', '이서', '하루'])
    expect((await ledger.createTransaction({ ...lunch, owner: kid.id })).owner).toBe(kid.id)
  })

  it('이름을 바꿔도 id는 그대로라 기록이 이어진다', async () => {
    const tx = await ledger.createTransaction({ ...lunch, owner: 'iseo' })
    expect(await ledger.updatePerson('iseo', { name: '배우자' }, today)).toMatchObject({ id: 'iseo', name: '배우자' })
    expect(tx.owner).toBe('iseo')
  })

  it('빈 이름·긴 이름·겹치는 이름·예산 줄 이름은 막는다', async () => {
    for (const [name, message] of [
      ['  ', '이름을 입력하세요.'],
      ['가'.repeat(11), '이름은 10자까지 쓸 수 있어요.'],
      [' 진우', '이미 있는 이름이에요.'],
      ['공용', '쓸 수 없는 이름이에요.'],
    ]) {
      await expect(ledger.createPerson({ name }), name).rejects.toThrow(message)
    }
    await expect(ledger.updatePerson('iseo', { name: '진우' }, today)).rejects.toThrow('이미 있는 이름이에요.')
    await expect(ledger.updatePerson('mom', { name: '엄마' }, today)).rejects.toMatchObject({ kind: 'not_found' })
    expect(await ledger.updatePerson('iseo', { name: '이서' }, today)).toMatchObject({ name: '이서' })
  })

  it('빼면 지난 기록은 그대로고, 새 내역에서는 고를 수 없다. 다시 추가하면 고를 수 있다', async () => {
    const tx = await ledger.createTransaction({ ...lunch, owner: 'iseo' })
    expect(await ledger.updatePerson('iseo', { hidden: true }, today)).toMatchObject({ hiddenMonth: '2026-12' })
    // 뺀 사람 몫의 내역은 몫을 둔 채 고칠 수 있다
    expect((await ledger.updateTransaction(tx.id, { ...lunch, amount: 5_000, owner: 'iseo' })).owner).toBe('iseo')
    await expect(ledger.createTransaction({ ...lunch, owner: 'iseo' })).rejects.toThrow('누구 몫인지 고르세요.')
    await expect(ledger.createPerson({ name: '이서' })).rejects.toThrow('목록에서 뺀 사람이에요.')
    await ledger.updatePerson('iseo', { hidden: false }, today)
    expect((await ledger.createTransaction({ ...lunch, owner: 'iseo' })).owner).toBe('iseo')
  })

  it('앞으로 기록할 자동 기록이 그 사람 몫이면 뺄 수 없고, 끝난 뒤에는 뺄 수 있다', async () => {
    const rule = await ledger.createRecurringRule(
      { frequency: 'monthly', endMonth: null, transaction: { ...lunch, owner: 'iseo' } },
      today,
    )
    await expect(ledger.updatePerson('iseo', { hidden: true }, today)).rejects.toThrow('이 사람 몫의 자동 기록이 있어요.')
    await ledger.endRule(rule.id, today)
    expect((await ledger.updatePerson('iseo', { hidden: true }, today)).hiddenMonth).toBe('2026-12')
  })

  it('예산에는 뺀 달까지만 줄이 있고, 새로 더한 사람은 0원 줄이 생긴다', async () => {
    await ledger.startAllocation(today)
    await ledger.saveAllocation(
      '2026-12',
      [
        { line: 'shared', amount: 1 },
        { line: 'jinwoo', amount: 2 },
        { line: 'iseo', amount: 3 },
        { line: 'fixed', amount: 4 },
        { line: 'saving', amount: 5 },
      ],
      today,
    )
    await ledger.updatePerson('iseo', { hidden: true }, today)
    const kid = await ledger.createPerson({ name: '하루' })
    const amounts = async (month: string) =>
      (await ledger.allocationFor(month)).allocation?.lines.map((l) => [l.line, l.amount])
    expect(await amounts('2026-12')).toEqual([['shared', 1], ['jinwoo', 2], ['iseo', 3], [kid.id, 0], ['fixed', 4], ['saving', 5]])
    expect(await amounts('2027-01')).toEqual([['shared', 1], ['jinwoo', 2], [kid.id, 0], ['fixed', 4], ['saving', 5]])
  })

  it('옛 기록을 가져와도 사람 목록은 남고, 옛 기록에 쓰인 예전 사람만 더한다', async () => {
    store.state = freshLedgerState(categoryId)
    const local = freshLedgerState(categoryId)
    const stamp = '2026-10-01T00:00:00.000Z'
    local.transactions = [
      {
        ...lunch,
        id: 'old',
        merchant: null,
        owner: 'iseo',
        excludeFromTotal: false,
        recurringRuleId: null,
        occurrenceDate: null,
        createdAt: stamp,
        updatedAt: stamp,
        deletedAt: null,
      },
    ]
    await ledger.importState({ ...local, people: [] })
    expect(await names()).toEqual(['나', '이서'])
  })
})

describe('사람 완전히 지우기', () => {
  const today = '2026-12-15'
  let store: MemoryStore
  let ledger: ReturnType<typeof createLedger>
  beforeEach(() => {
    store = new MemoryStore()
    ledger = createLedger(store)
  })
  const setBudget = async () => {
    await ledger.startAllocation(today)
    await ledger.saveAllocation(
      '2026-12',
      [
        { line: 'shared', amount: 1 },
        { line: 'jinwoo', amount: 2 },
        { line: 'iseo', amount: 3 },
        { line: 'fixed', amount: 4 },
        { line: 'saving', amount: 5 },
      ],
      today,
    )
  }
  const amounts = async (month: string) =>
    (await ledger.allocationFor(month)).allocation?.lines.map((l) => [l.line, l.amount])

  it('내역(휴지통 포함)·자동 기록·예산을 고른 몫으로 옮기고 지운다', async () => {
    await setBudget()
    const kept = await ledger.createTransaction({ ...lunch, owner: 'iseo' })
    const trashed = await ledger.createTransaction({ ...lunch, owner: 'iseo' })
    await ledger.deleteTransaction(trashed.id)
    await ledger.createRecurringRule(
      { frequency: 'monthly', endMonth: null, transaction: { ...lunch, date: '2026-12-25', owner: 'iseo' } },
      today,
    )
    expect(await ledger.personReferences('iseo')).toEqual({ transactions: 1, trashed: 1, rules: 1 })
    await expect(ledger.deletePerson('iseo', null)).rejects.toThrow('누구 몫으로 옮길지 고르세요.')
    for (const bad of ['iseo', 'mom']) {
      await expect(ledger.deletePerson('iseo', bad)).rejects.toThrow('공용이나 다른 사람을 고르세요.')
    }

    await ledger.deletePerson('iseo', 'jinwoo')
    expect((await ledger.listPeople()).map((p) => p.id)).toEqual(['jinwoo'])
    expect(store.state!.transactions.map((t) => t.owner)).toEqual(['jinwoo', 'jinwoo'])
    expect(store.state!.transactions.find((t) => t.id === kept.id)!.updatedAt).toBe(kept.updatedAt)
    expect(store.state!.recurringRules[0].values[0].owner).toBe('jinwoo')
    expect(await amounts('2026-12')).toEqual([['shared', 1], ['jinwoo', 5], ['fixed', 4], ['saving', 5]])
    // 지운 이름은 다시 쓸 수 있다
    expect((await ledger.createPerson({ name: '이서' })).id).not.toBe('iseo')
  })

  it('기록이 없으면 옮길 몫 없이 지우고 예산 줄도 없앤다', async () => {
    await setBudget()
    await ledger.deletePerson('iseo', null)
    expect(await amounts('2026-12')).toEqual([['shared', 1], ['jinwoo', 2], ['fixed', 4], ['saving', 5]])
  })

  it('전에 뺀 사람을 지워도 뺀 뒤 달의 예산은 늘지 않는다', async () => {
    await setBudget()
    await ledger.createTransaction({ ...lunch, owner: 'iseo' })
    await ledger.updatePerson('iseo', { hidden: true }, today)
    await ledger.deletePerson('iseo', 'shared')
    expect(await amounts('2026-12')).toEqual([['shared', 4], ['jinwoo', 2], ['fixed', 4], ['saving', 5]])
    expect(await amounts('2027-01')).toEqual([['shared', 1], ['jinwoo', 2], ['fixed', 4], ['saving', 5]])
  })

  it('마지막 한 명과 없는 사람은 지울 수 없고, 뺀 사람에게는 옮길 수 없다', async () => {
    await ledger.updatePerson('iseo', { hidden: true }, today)
    await expect(ledger.deletePerson('jinwoo', 'iseo')).rejects.toThrow('공용이나 다른 사람을 고르세요.')
    await ledger.deletePerson('iseo', null)
    await expect(ledger.deletePerson('jinwoo', 'shared')).rejects.toThrow('사람이 한 명은 있어야 해요.')
    await expect(ledger.deletePerson('mom', null)).rejects.toMatchObject({ kind: 'not_found' })
  })
})

describe('휴지통 비우기', () => {
  const today = '2026-12-15'
  let store: MemoryStore
  let ledger: ReturnType<typeof createLedger>
  beforeEach(() => {
    store = new MemoryStore()
    ledger = createLedger(store)
  })
  const monthly = (date: string, endMonth: string | null = null) =>
    ledger.createRecurringRule({ frequency: 'monthly', endMonth, transaction: { ...lunch, date } }, today)

  it('휴지통의 내역만 실제로 지운다. 비어 있으면 아무 일 없다', async () => {
    const kept = await ledger.createTransaction(lunch)
    const gone = await ledger.createTransaction(lunch)
    await ledger.deleteTransaction(gone.id)
    await ledger.emptyTrash()
    await ledger.emptyTrash()
    expect(store.state!.transactions.map((t) => t.id)).toEqual([kept.id])
    await expect(ledger.restoreTransactions([gone.id])).rejects.toMatchObject({ kind: 'not_found' })
  })

  it('비운 자동 기록 회차는 지난 회차도 예정 회차도 다시 생기지 않는다', async () => {
    const rule = await monthly('2026-11-10')
    const past = store.state!.transactions.find((t) => t.occurrenceDate === '2026-11-10')!
    await ledger.deleteTransaction(past.id)
    await ledger.skipOccurrence(rule.id, '2027-01-10')
    await ledger.emptyTrash()
    expect(await ledger.runRecurring(today)).toBe(0)
    expect(await ledger.listMonthEntries('2026-11', today)).toEqual([])
    expect(await ledger.listMonthEntries('2027-01', today)).toEqual([])
    expect(await ledger.listMonthEntries('2027-02', today)).toHaveLength(1)
    await expect(ledger.saveOccurrence(rule.id, '2027-01-10', lunch)).rejects.toThrow('이미 지워진 내역입니다.')
    await expect(ledger.skipOccurrence(rule.id, '2027-01-10')).rejects.toThrow('이미 지워진 내역입니다.')
    // 날짜가 되어도 채우지 않는다
    await ledger.runRecurring('2027-01-20')
    expect(store.state!.transactions.map((t) => t.occurrenceDate)).toEqual(['2026-12-10'])
  })

  it('종료를 늦추면 다시 열린 기간의 비운 회차는 다시 생긴다(휴지통 회차와 같다)', async () => {
    const rule = await monthly('2026-12-20')
    await ledger.saveOccurrence(rule.id, '2027-02-20', { ...lunch, date: '2027-02-20' })
    await ledger.updateRule(rule.id, { content: null, endMonth: '2027-01' }, today)
    await ledger.emptyTrash()
    expect(await ledger.listMonthEntries('2027-02', today)).toEqual([])
    await ledger.updateRule(rule.id, { content: null, endMonth: null }, today)
    expect(await ledger.listMonthEntries('2027-02', today)).toHaveLength(1)
  })
})
