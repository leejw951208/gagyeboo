import type { AllocationLine, LedgerState, RuleContent, TransactionInput } from '@gagyeboo/shared/ledger'
import { describe, expect, it, vi } from 'vitest'
import {
  ApiError,
  CONNECTION_ERROR,
  REQUEST_TIMEOUT_MS,
  createApiLedger,
  isConnectionError,
  type ApiLedger,
} from './apiLedger'

// 서버 API 클라이언트: 장부 코어와 같은 함수를 부르면 맞는 경로·메서드·본문으로 요청하는지,
// 오류 응답의 message를 그대로 던지는지 fetch를 흉내 내어 본다

const today = '2026-11-30'

/** 분배 저장 본문: 공용·진우·이서·고정·저축·투자 다섯 줄 */
const ALLOCATION_LINES_INPUT: AllocationLine[] = [
  { line: 'shared', amount: 1_000_000, daily: true },
  { line: 'jinwoo', amount: 300_000, daily: false },
  { line: 'iseo', amount: 300_000, daily: false },
  { line: 'fixed', amount: 810_000 },
  { line: 'saving', amount: 500_000 },
]

const lunch: TransactionInput = {
  type: 'expense',
  amount: 12000,
  date: '2026-11-28',
  categoryId: 'c-1',
  paymentMethod: '신한카드',
  memo: null,
}

const content: RuleContent = {
  type: 'expense',
  amount: 55000,
  categoryId: 'c-2',
  paymentMethod: null,
  memo: '통신비',
}

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } })

/** 응답을 정해 둔 fetch 흉내와 그걸 쓰는 클라이언트 */
function setup(respond: () => Response | Promise<Response> = () => json({ ok: true })) {
  const fetch = vi.fn<(url: string, init?: RequestInit) => Promise<Response>>(async () => respond())
  const ledger = createApiLedger(fetch)
  const request = (index = 0) => {
    const [url, init = {}] = fetch.mock.calls[index]
    const headers = new Headers(init.headers)
    return {
      url,
      method: init.method ?? 'GET',
      contentType: headers.get('Content-Type'),
      body: typeof init.body === 'string' ? JSON.parse(init.body) : init.body,
    }
  }
  return { fetch, ledger, request }
}

type Case = [name: string, call: (l: ApiLedger) => Promise<unknown>, method: string, url: string, body?: unknown]

const reads: Case[] = [
  ['분류 목록', (l) => l.listCategories(), 'GET', '/api/categories'],
  ['사람 목록', (l) => l.listPeople(), 'GET', '/api/people'],
  ['사람 몫의 데이터 수', (l) => l.personReferences('p 1'), 'GET', '/api/people/p%201/references'],
  ['분류를 쓰는 데이터 수', (l) => l.categoryReferences('c 1'), 'GET', '/api/categories/c%201/references'],
  ['그 달 내역(오늘은 보내지 않음)', (l) => l.listMonthEntries('2026-11', today), 'GET', '/api/entries?month=2026-11'],
  ['분류 사용 횟수', (l) => l.categoryUsage(), 'GET', '/api/category-usage'],
  ['결제수단', (l) => l.paymentMethods(), 'GET', '/api/payment-methods'],
  ['반복 목록', (l) => l.listRecurringRules(), 'GET', '/api/recurring-rules'],
  [
    '회차 지우기 안내',
    (l) => l.previewDeleteFrom('r-1', '2026-12-25', today),
    'GET',
    '/api/recurring-rules/r-1/occurrences/2026-12-25/delete-preview',
  ],
  ['그 달 분배', (l) => l.allocationFor('2026-11'), 'GET', '/api/allocations/2026-11'],
  ['휴지통', (l) => l.listTrash(), 'GET', '/api/transactions/trash'],
  [
    '모든 달 검색(오늘은 보내지 않음, 검색어는 쿼리로)',
    (l) => l.searchEntries('점심 12,000', today),
    'GET',
    '/api/transactions/search?q=%EC%A0%90%EC%8B%AC+12%2C000',
  ],
  ['최근 6개월 합계(끝 달만 보냄)', (l) => l.monthTotals('2026-11'), 'GET', '/api/stats/months?end=2026-11'],
]

const writes: Case[] = [
  ['분류 추가', (l) => l.createCategory({ type: 'expense', name: '간식' }), 'POST', '/api/categories', { type: 'expense', name: '간식' }],
  ['분류 고치기', (l) => l.updateCategory('c-1', { name: '식료품' }), 'PATCH', '/api/categories/c-1', { name: '식료품' }],
  ['분류 아이콘·색 고르기', (l) => l.updateCategory('c-1', { icon: '🍜', color: 'red' }), 'PATCH', '/api/categories/c-1', { icon: '🍜', color: 'red' }],
  // null은 빠뜨리지 않고 그대로 보내야 서버가 기본 모양으로 되돌린다
  ['분류 기본 모양으로', (l) => l.updateCategory('c-1', { icon: null, color: null }), 'PATCH', '/api/categories/c-1', { icon: null, color: null }],
  ['분류 월 한도', (l) => l.updateCategory('c-1', { name: '외식', excludeFromTotal: false, monthlyLimit: 300_000 }), 'PATCH', '/api/categories/c-1', { name: '외식', excludeFromTotal: false, monthlyLimit: 300_000 }],
  // 한도 지우기(null)도 빠뜨리지 않고 보낸다
  ['분류 한도 지우기', (l) => l.updateCategory('c-1', { monthlyLimit: null }), 'PATCH', '/api/categories/c-1', { monthlyLimit: null }],
  ['내역 추가', (l) => l.createTransaction(lunch), 'POST', '/api/transactions', lunch],
  // 화면이 정한 id를 본문에 함께 보낸다(같은 id로 다시 보내도 서버에 하나만 생긴다)
  [
    '내역 추가(화면이 정한 id)',
    (l) => l.createTransaction(lunch, '0b5e7a52-3c1d-4f6e-9a8b-7c6d5e4f3a21'),
    'POST',
    '/api/transactions',
    { ...lunch, id: '0b5e7a52-3c1d-4f6e-9a8b-7c6d5e4f3a21' },
  ],
  // 가맹점은 고칠 때 보낸 그대로(null이면 지우기, 빠지면 서버가 그대로 둔다)
  [
    '내역 고치기(가맹점 지우기)',
    (l) => l.updateTransaction('t-1', { ...lunch, merchant: null }),
    'PATCH',
    '/api/transactions/t-1',
    { ...lunch, merchant: null },
  ],
  [
    '붙여넣기 초안 맞춰 보기(해석 결과만 보냄)',
    (l) => l.lookupDrafts([{ type: 'expense', amount: 12000, date: '2026-12-03', merchant: '스타벅스', cancel: false }]),
    'POST',
    '/api/transactions/lookup',
    { items: [{ type: 'expense', amount: 12000, date: '2026-12-03', merchant: '스타벅스', cancel: false }] },
  ],
  [
    '붙여넣기 초안 한 번에 저장',
    (l) =>
      l.applyDrafts({
        create: [{ ...lunch, merchant: '스타벅스' }],
        trash: ['t-1'],
        reduce: [{ id: 't-2', newAmount: 8000 }],
      }),
    'POST',
    '/api/transactions/apply',
    { create: [{ ...lunch, merchant: '스타벅스' }], trash: ['t-1'], reduce: [{ id: 't-2', newAmount: 8000 }] },
  ],
  ['내역 고치기', (l) => l.updateTransaction('t-1', lunch), 'PATCH', '/api/transactions/t-1', lunch],
  [
    '자동 기록 만들기',
    (l) => l.createRecurringRule({ frequency: 'monthly', endMonth: null, transaction: lunch }, today),
    'POST',
    '/api/recurring-rules',
    { frequency: 'monthly', endMonth: null, transaction: lunch },
  ],
  [
    '자동 기록 고치기',
    (l) => l.updateRule('r-1', { content, endMonth: '2027-03' }, today),
    'PATCH',
    '/api/recurring-rules/r-1',
    { content, endMonth: '2027-03' },
  ],
  [
    '이 내역만',
    (l) => l.saveOccurrence('r-1', '2026-12-25', lunch),
    'PUT',
    '/api/recurring-rules/r-1/occurrences/2026-12-25',
    lunch,
  ],
  [
    '이후 모두',
    (l) => l.updateFromOccurrence('r-1', '2026-12-25', content),
    'PUT',
    '/api/recurring-rules/r-1/from/2026-12-25',
    content,
  ],
  [
    '일반 내역을 자동 기록으로',
    (l) => l.makeRecurring('t-1', { frequency: 'yearly', endMonth: null, transaction: lunch }, today),
    'POST',
    '/api/transactions/t-1/recurring',
    { frequency: 'yearly', endMonth: null, transaction: lunch },
  ],
  [
    '이 회차만 건너뛰기(본문 없음, 건너뛴 내역을 받음)',
    (l) => l.skipOccurrence('r-1', '2026-12-25'),
    'POST',
    '/api/recurring-rules/r-1/occurrences/2026-12-25/skip',
    {},
  ],
  ['분배 시작(본문 없음)', (l) => l.startAllocation(today), 'POST', '/api/allocations/start', {}],
  [
    '예산 저장(그 달, 다섯 줄)',
    (l) => l.saveAllocation('2027-01', ALLOCATION_LINES_INPUT, today),
    'PUT',
    '/api/allocations/2027-01',
    { lines: ALLOCATION_LINES_INPUT },
  ],
]

const noContent: Case[] = [
  ['사람 완전히 지우기(옮길 몫)', (l) => l.deletePerson('p-1', 'shared'), 'DELETE', '/api/people/p-1?moveTo=shared'],
  ['사람 완전히 지우기(기록 없음)', (l) => l.deletePerson('p-1', null), 'DELETE', '/api/people/p-1'],
  ['휴지통 비우기', (l) => l.emptyTrash(), 'DELETE', '/api/transactions/trash'],
  ['내역 지우기', (l) => l.deleteTransaction('t-1'), 'DELETE', '/api/transactions/t-1'],
  [
    '여러 건 지우기',
    (l) => l.deleteTransactions(['t-1', 't-2']),
    'POST',
    '/api/transactions/delete',
    { ids: ['t-1', 't-2'] },
  ],
  [
    '휴지통에서 되살리기',
    (l) => l.restoreTransactions(['t-1']),
    'POST',
    '/api/transactions/restore',
    { ids: ['t-1'] },
  ],
  ['분류 지우기(옮길 곳 없음)', (l) => l.deleteCategory('c-1', null), 'DELETE', '/api/categories/c-1'],
  ['분류 지우기(옮기기)', (l) => l.deleteCategory('c-1', 'c 2'), 'DELETE', '/api/categories/c-1?moveTo=c+2'],
  ['반복 끝내기(본문 없음)', (l) => l.endRule('r-1', today), 'POST', '/api/recurring-rules/r-1/end', {}],
  [
    '이 회차까지 남기고 자동 기록 끄기(본문 없음)',
    (l) => l.endRuleAfter('r-1', '2026-12-25', today),
    'POST',
    '/api/recurring-rules/r-1/occurrences/2026-12-25/end',
    {},
  ],
  ['끝난 반복 지우기', (l) => l.removeRule('r-1', today), 'DELETE', '/api/recurring-rules/r-1'],
  ['그 회차부터 지우기', (l) => l.deleteFromOccurrence('r-1', '2026-12-25'), 'DELETE', '/api/recurring-rules/r-1/occurrences/2026-12-25'],
]

describe('서버 API 클라이언트', () => {
  it.each(reads)('%s: 본문 없이 읽고 응답을 그대로 돌려준다', async (_name, call, method, url) => {
    const { ledger, request } = setup(() => json([{ id: 'x' }]))
    expect(await call(ledger)).toEqual([{ id: 'x' }])
    expect(request()).toMatchObject({ url, method, body: undefined })
  })

  it.each(writes)('%s: JSON 본문을 보낸다', async (_name, call, method, url, body) => {
    const { ledger, request } = setup(() => json({ id: 'saved' }, method === 'POST' ? 201 : 200))
    expect(await call(ledger)).toEqual({ id: 'saved' })
    expect(request()).toEqual({ url, method, contentType: 'application/json', body })
  })

  it.each(noContent)('%s: 성공 본문이 없으면(204) undefined', async (_name, call, method, url, body) => {
    const { ledger, request } = setup(() => new Response(null, { status: 204 }))
    expect(await call(ledger)).toBeUndefined()
    expect(request()).toMatchObject({ url, method, body })
    // POST는 본문이 없어도 JSON으로 보내야 서버가 받는다(415 방지)
    if (method === 'POST') expect(request().contentType).toBe('application/json')
  })

  it('옛 기록 옮기기는 장부 전체를 보내고 넣은 개수를 받는다', async () => {
    const state: LedgerState = {
      version: 1,
      categories: [],
      people: [],
      transactions: [],
      recurringRules: [],
      allocations: [],
    }
    const counts = { categories: 0, transactions: 0, recurringRules: 0, allocations: 0 }
    const { ledger, request } = setup(() => json(counts, 201))
    expect(await ledger.importState(state)).toEqual(counts)
    expect(request()).toEqual({
      url: '/api/import',
      method: 'POST',
      contentType: 'application/json',
      body: state,
    })
  })

  it('오류 응답은 서버가 준 문구와 상태 코드로 던진다', async () => {
    const { ledger } = setup(() => json({ message: '금액을 1원 이상 정수로 입력하세요.' }, 400))
    const error = await ledger.createTransaction(lunch).catch((e: unknown) => e)
    expect(error).toBeInstanceOf(ApiError)
    expect(error).toMatchObject({ message: '금액을 1원 이상 정수로 입력하세요.', status: 400 })
  })

  it('409도 문구를 그대로 던진다', async () => {
    const { ledger } = setup(() => json({ message: '서버 장부에 이미 기록이 있어 옮길 수 없어요.' }, 409))
    await expect(
      ledger.importState({ version: 1, categories: [], people: [], transactions: [], recurringRules: [], allocations: [] }),
    ).rejects.toMatchObject({ message: '서버 장부에 이미 기록이 있어 옮길 수 없어요.', status: 409 })
  })

  it('서버에 닿지 못하면(fetch 실패) 서버를 켜 두라고 알린다', async () => {
    const { ledger } = setup(() => Promise.reject(new TypeError('Failed to fetch')))
    await expect(ledger.listCategories()).rejects.toThrow(
      '서버에 연결할 수 없어요. 맥에서 서버가 켜져 있는지 확인하세요.',
    )
    expect(CONNECTION_ERROR).toBe('서버에 연결할 수 없어요. 맥에서 서버가 켜져 있는지 확인하세요.')
  })

  it('응답이 정해 둔 시간 안에 오지 않으면 요청을 끊고 연결 오류로 본다(집 밖에서 내부 주소로 보낼 때)', async () => {
    vi.useFakeTimers()
    try {
      // 끊기 전까지 답하지 않는 fetch. 끊기면(abort) 브라우저처럼 거절한다
      const fetch = vi.fn<(url: string, init?: RequestInit) => Promise<Response>>(
        (_url, init) =>
          new Promise((_resolve, reject) => {
            init?.signal?.addEventListener('abort', () => reject(new DOMException('aborted', 'AbortError')))
          }),
      )
      const pending = createApiLedger(fetch)
        .listCategories()
        .catch((e: unknown) => e)
      await vi.advanceTimersByTimeAsync(REQUEST_TIMEOUT_MS - 1)
      expect(fetch.mock.calls[0][1]?.signal?.aborted).toBe(false)
      await vi.advanceTimersByTimeAsync(1)
      const error = await pending
      expect(error).toMatchObject({ message: CONNECTION_ERROR, status: null })
      expect(isConnectionError(error)).toBe(true)
    } finally {
      vi.useRealTimers()
    }
  })

  it('중간(개발 프록시 등)에서 문구 없이 5xx로 끊기면 연결 실패로 알린다', async () => {
    const { ledger } = setup(() => new Response('', { status: 500, headers: { 'Content-Type': 'text/plain' } }))
    await expect(ledger.listCategories()).rejects.toMatchObject({ message: CONNECTION_ERROR, status: 500 })
  })

  it('연결 오류: 서버에 닿지 못했거나 중간이 문구 없이 5xx로 끊었을 때만(보낼 줄에 넣을지 정한다)', async () => {
    const thrown = async (respond: () => Response | Promise<Response>) =>
      setup(respond).ledger.listCategories().catch((e: unknown) => e)
    expect(isConnectionError(await thrown(() => Promise.reject(new TypeError('Failed to fetch'))))).toBe(true)
    expect(isConnectionError(await thrown(() => new Response('', { status: 502 })))).toBe(true)
    // 서버가 답한 거절·오류는 연결 오류가 아니다
    expect(isConnectionError(await thrown(() => json({ message: '카테고리를 고르세요.' }, 400)))).toBe(false)
    expect(isConnectionError(await thrown(() => json({ message: '서버 오류' }, 500)))).toBe(false)
    expect(isConnectionError(await thrown(() => new Response('nope', { status: 404 })))).toBe(false)
    expect(isConnectionError(new Error(CONNECTION_ERROR))).toBe(false)
    expect(isConnectionError(null)).toBe(false)
  })

  it('문구 없는 다른 오류도 알아볼 수 있는 문구로 던진다', async () => {
    const { ledger } = setup(() => new Response('nope', { status: 404 }))
    await expect(ledger.listCategories()).rejects.toMatchObject({ status: 404 })
    await expect(ledger.listCategories()).rejects.toThrow('서버 응답을 읽을 수 없어요.')
  })
})
