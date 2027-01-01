import type { Ledger, MonthTotals, YearMonth } from '@gagyeboo/shared/ledger'

// 서버 장부 API(apps/api, docs/development.md의 API 표)를 부르는 클라이언트.
// 장부 코어(Ledger)와 같은 함수 이름·인자·반환 모양이라, 화면 쪽(queries.ts의 TanStack Query 훅)은 그대로 쓴다.
// 오늘은 서버가 정하므로 코어의 today 인자는 받기만 하고 보내지 않는다.
// 서버가 켜질 때·조회할 때 반복 회차를 채우므로 runRecurring은 없고, 화면이 쓰지 않는 listTransactions도 없다.
// 최근 달 합계(monthTotals)는 서버가 늘 STATS_MONTHS(6)개월을 주므로 끝 달만 받는다.

export type ApiLedger = Omit<Ledger, 'runRecurring' | 'listTransactions' | 'monthTotals'> & {
  /** end와 그 앞 5개월의 달별 수입·지출 합계. 오래된 달부터 */
  monthTotals(end: YearMonth): Promise<MonthTotals[]>
}

/** 서버에 닿지 못했을 때 화면에 보이는 문구 */
export const CONNECTION_ERROR = '서버에 연결할 수 없어요. 맥에서 서버가 켜져 있는지 확인하세요.'
const UNREADABLE = '서버 응답을 읽을 수 없어요.'

/** 서버가 오류로 답했거나 닿지 못함. status는 응답 상태 코드(닿지 못했으면 null) */
export class ApiError extends Error {
  readonly status: number | null

  constructor(message: string, status: number | null) {
    super(message)
    this.name = 'ApiError'
    this.status = status
  }
}

/**
 * 응답을 기다리는 시간(ms). 집 밖에서 휴대폰 데이터로 집 안 주소(192.168.x.x)에 보내면 브라우저가 한참 뒤에야
 * 포기하므로, 이 시간이 지나면 끊고 연결 오류로 본다(새 내역은 보낼 줄로 간다).
 * 끊긴 요청이 실제로는 서버에 닿았어도, 새 내역은 화면이 정한 id로 보내므로 다시 보내도 하나만 생긴다
 */
export const REQUEST_TIMEOUT_MS = 8000

type Fetch = (url: string, init?: RequestInit) => Promise<Response>

const BASE = '/api'

/** 경로 조각(id·날짜·달)을 주소에 넣는다 */
const seg = (value: string) => encodeURIComponent(value)

/** 오류 응답의 문구. 서버는 늘 { message }로 답한다 */
async function errorOf(res: Response): Promise<ApiError> {
  const body: unknown = await res.json().catch(() => null)
  const message = (body as { message?: unknown } | null)?.message
  if (typeof message === 'string' && message !== '') return new ApiError(message, res.status)
  // 문구 없는 5xx는 서버가 아니라 중간(개발 때 Vite 프록시 등)이 서버에 닿지 못한 것이다
  if (res.status >= 500) return new ApiError(CONNECTION_ERROR, res.status)
  return new ApiError(`${UNREADABLE} (${res.status})`, res.status)
}

/**
 * 서버에 닿지 못한 오류인지: 응답이 없었거나(fetch 실패), 중간(개발 프록시 등)이 문구 없이 5xx로 끊었을 때.
 * 서버가 답한 거절(4xx)·오류는 아니다. 새 내역을 보낼 줄에 넣을지, 기기에 둔 목록을 쓸지 정할 때 본다
 */
export function isConnectionError(error: unknown): boolean {
  if (!(error instanceof ApiError)) return false
  return error.status === null || (error.status >= 500 && error.message === CONNECTION_ERROR)
}

/** fetch는 브라우저 것을 쓴다. 테스트는 흉내 낸 것을 넘긴다 */
export function createApiLedger(fetchFn: Fetch = (url, init) => fetch(url, init)): ApiLedger {
  async function call<T>(method: string, path: string, body?: unknown): Promise<T> {
    const init: RequestInit = { method, headers: { Accept: 'application/json' } }
    // 서버는 JSON이 아닌 POST를 받지 않는다(415). 본문이 없는 POST도 빈 객체를 JSON으로 보낸다
    if (body !== undefined || method === 'POST') {
      init.headers = { ...init.headers, 'Content-Type': 'application/json' }
      init.body = JSON.stringify(body ?? {})
    }
    // 응답(머리)이 REQUEST_TIMEOUT_MS 안에 오지 않으면 끊는다
    const controller = new AbortController()
    const timer = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS)
    init.signal = controller.signal
    let res: Response
    try {
      res = await fetchFn(`${BASE}${path}`, init)
    } catch {
      throw new ApiError(CONNECTION_ERROR, null)
    } finally {
      clearTimeout(timer)
    }
    if (!res.ok) throw await errorOf(res)
    // 성공 본문이 없으면(204) undefined
    if (res.status === 204) return undefined as T
    try {
      return (await res.json()) as T
    } catch {
      throw new ApiError(UNREADABLE, res.status)
    }
  }

  const get = <T>(path: string) => call<T>('GET', path)

  return {
    listCategories: () => get('/categories'),
    createCategory: (input) => call('POST', '/categories', input),
    updateCategory: (id, patch) => call('PATCH', `/categories/${seg(id)}`, patch),
    categoryReferences: (id) => get(`/categories/${seg(id)}/references`),
    deleteCategory: (id, moveTo) =>
      call(
        'DELETE',
        `/categories/${seg(id)}${moveTo === null ? '' : `?${new URLSearchParams({ moveTo })}`}`,
      ),

    listPeople: () => get('/people'),
    createPerson: (input) => call('POST', '/people', input),
    updatePerson: (id, patch) => call('PATCH', `/people/${seg(id)}`, patch),

    personReferences: (id) => get(`/people/${seg(id)}/references`),
    deletePerson: (id, moveTo) =>
      call('DELETE', `/people/${seg(id)}${moveTo === null ? '' : `?${new URLSearchParams({ moveTo })}`}`),

    allocationFor: (month) => get(`/allocations/${seg(month)}`),
    startAllocation: () => call('POST', '/allocations/start'),
    saveAllocation: (month, lines) => call('PUT', `/allocations/${seg(month)}`, { lines }),

    listRecurringRules: () => get('/recurring-rules'),
    createRecurringRule: (input) => call('POST', '/recurring-rules', input),
    makeRecurring: (transactionId, input) =>
      call('POST', `/transactions/${seg(transactionId)}/recurring`, input),
    listMonthEntries: (month) => get(`/entries?${new URLSearchParams({ month })}`),
    saveOccurrence: (ruleId, occurrenceDate, input) =>
      call('PUT', `/recurring-rules/${seg(ruleId)}/occurrences/${seg(occurrenceDate)}`, input),
    updateFromOccurrence: (ruleId, occurrenceDate, content) =>
      call('PUT', `/recurring-rules/${seg(ruleId)}/from/${seg(occurrenceDate)}`, content),
    previewDeleteFrom: (ruleId, occurrenceDate) =>
      get(`/recurring-rules/${seg(ruleId)}/occurrences/${seg(occurrenceDate)}/delete-preview`),
    deleteFromOccurrence: (ruleId, occurrenceDate) =>
      call('DELETE', `/recurring-rules/${seg(ruleId)}/occurrences/${seg(occurrenceDate)}`),
    skipOccurrence: (ruleId, occurrenceDate) =>
      call('POST', `/recurring-rules/${seg(ruleId)}/occurrences/${seg(occurrenceDate)}/skip`),
    updateRule: (ruleId, change) =>
      call('PATCH', `/recurring-rules/${seg(ruleId)}`, {
        content: change.content,
        endMonth: change.endMonth,
        fixedCost: change.fixedCost,
      }),
    endRule: (ruleId) => call('POST', `/recurring-rules/${seg(ruleId)}/end`),
    endRuleAfter: (ruleId, occurrenceDate) =>
      call('POST', `/recurring-rules/${seg(ruleId)}/occurrences/${seg(occurrenceDate)}/end`),
    removeRule: (ruleId) => call('DELETE', `/recurring-rules/${seg(ruleId)}`),

    categoryUsage: () => get('/category-usage'),
    paymentMethods: () => get('/payment-methods'),
    // 화면이 id를 정했으면 본문에 함께 보낸다. 같은 id로 다시 보내도 서버에 하나만 생긴다
    createTransaction: (input, id) =>
      call('POST', '/transactions', id === undefined ? input : { ...input, id }),
    updateTransaction: (id, input) => call('PATCH', `/transactions/${seg(id)}`, input),
    deleteTransaction: (id) => call('DELETE', `/transactions/${seg(id)}`),
    searchEntries: (query) => get(`/transactions/search?${new URLSearchParams({ q: query })}`),
    listTrash: () => get('/transactions/trash'),
    deleteTransactions: (ids) => call('POST', '/transactions/delete', { ids }),
    emptyTrash: () => call('DELETE', '/transactions/trash'),
    restoreTransactions: (ids) => call('POST', '/transactions/restore', { ids }),
    // 붙여넣기: 문자 원문은 보내지 않고 화면이 해석한 결과(유형·금액·날짜·가맹점·취소 여부)만 보낸다
    lookupDrafts: (items) => call('POST', '/transactions/lookup', { items }),
    applyDrafts: (input) => call('POST', '/transactions/apply', input),

    monthTotals: (end) => get(`/stats/months?${new URLSearchParams({ end })}`),

    importState: (local) => call('POST', '/import', local),
  }
}
