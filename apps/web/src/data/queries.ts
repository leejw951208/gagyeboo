import {
  msUntilNextKstMidnight,
  todayKST,
  type AllocationLine,
  type Category,
  type CategoryPatch,
  type DraftQuery,
  type DraftsApply,
  type IsoDate,
  type NewCategoryInput,
  type NewRecurringInput,
  type Person,
  type PersonPatch,
  type RuleContent,
  type TransactionInput,
  type YearMonth,
} from '@gagyeboo/shared/ledger'
import {
  keepPreviousData,
  useMutation,
  useQuery,
  useQueryClient,
  type QueryClient,
} from '@tanstack/react-query'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { createApiLedger } from './apiLedger'
import { browserStorage, moveLocalRecords, type LocalRecords, type MoveStorage } from './moveLocal'
import { withOfflineCache } from './offlineCache'
import {
  OUTBOX_KEY,
  createOutboxFlusher,
  putInOutbox,
  readOutbox,
  removeFromOutbox,
  watchOutbox,
  type OutboxItem,
} from './outbox'
import { EVENTS_URL, watchServerEvents } from './serverEvents'

// 데이터는 모두 TanStack Query로 서버 장부 API에서 읽는다(apiLedger.ts).
// 다른 기기가 바꾸면 서버의 변경 알림(SSE)을 받아 다시 불러온다(useServerEvents).
// 오프라인 입력: 분류·사람·결제수단·자주 쓴 분류는 기기에도 두어 서버에 닿지 못할 때 꺼내 쓰고(offlineCache.ts),
// 연결 오류로 저장하지 못한 새 내역은 보낼 줄에 두었다가 연결되면 보낸다(outbox.ts, useOutbox).

const ledger = createApiLedger()

export const ledgerKeys = {
  all: ['ledger'] as const,
  categories: ['ledger', 'categories'] as const,
  people: ['ledger', 'people'] as const,
  entries: (month: YearMonth, today: IsoDate) => ['ledger', 'entries', month, today] as const,
  recurring: ['ledger', 'recurring'] as const,
  usage: ['ledger', 'category-usage'] as const,
  paymentMethods: ['ledger', 'payment-methods'] as const,
  allocation: (month: YearMonth) => ['ledger', 'allocation', month] as const,
  trash: ['ledger', 'trash'] as const,
  search: (query: string, today: IsoDate) => ['ledger', 'search', query, today] as const,
  monthTotals: (end: YearMonth, today: IsoDate) => ['ledger', 'stats', 'months', end, today] as const,
}

export function useCategories() {
  const query = useQuery({
    queryKey: ledgerKeys.categories,
    // 서버에 닿지 못하면 마지막으로 받은 목록(기록 시트를 쓸 수 있게)
    queryFn: () => withOfflineCache(browserStorage(), 'categories', ledger.listCategories)(),
  })
  const byId = useMemo(
    () => new Map<string, Category>((query.data ?? []).map((c) => [c.id, c])),
    [query.data],
  )
  return { ...query, byId }
}

const NO_PEOPLE: readonly Person[] = []

/** 사람 목록(뺀 사람 포함). 이름표와 누구 몫 고르기에 쓴다. 서버에 닿지 못하면 마지막으로 받은 목록 */
export function usePeople(): readonly Person[] {
  const query = useQuery({
    queryKey: ledgerKeys.people,
    queryFn: () => withOfflineCache(browserStorage(), 'people', ledger.listPeople)(),
  })
  return query.data ?? NO_PEOPLE
}

export function useCreatePerson() {
  return useLedgerMutation((name: string) => ledger.createPerson({ name }))
}

export function useUpdatePerson() {
  return useLedgerMutation(({ id, patch }: { id: string; patch: PersonPatch }) =>
    ledger.updatePerson(id, patch, todayKST()),
  )
}

export function usePersonReferences(id: string) {
  return useQuery({
    queryKey: ['ledger', 'person-references', id],
    queryFn: () => ledger.personReferences(id),
    staleTime: 0,
  })
}

/** 사람을 완전히 지우기. 그 사람 몫의 기록이 있으면 moveTo로 옮긴 뒤 지운다 */
export function useDeletePerson() {
  return useLedgerMutation(({ id, moveTo }: { id: string; moveTo: string | null }) => ledger.deletePerson(id, moveTo))
}

/**
 * 그 달의 내역과 예정 반복 회차. 예정 판정은 서버가 서버의 오늘로 한다.
 * today는 보내지 않지만 쿼리 키에 넣어, 자정을 넘기면(다시 열면) 다시 불러온다
 */
export function useMonthEntries(month: YearMonth, today: IsoDate) {
  return useQuery({
    queryKey: ledgerKeys.entries(month, today),
    queryFn: () => ledger.listMonthEntries(month, today),
  })
}

export function useRecurringRules() {
  return useQuery({ queryKey: ledgerKeys.recurring, queryFn: ledger.listRecurringRules })
}

/**
 * 한국 시간 오늘. 앱이 다시 화면에 나타날 때와, 화면을 계속 켜 둔 채 자정이 지날 때 다시 계산한다.
 * (PC에서 탭을 띄워 둔 채 밤을 넘기면 어제의 예정이 실제 내역으로 바뀌어야 한다)
 */
export function useToday(): IsoDate {
  const [today, setToday] = useState(() => todayKST())
  useEffect(() => {
    const refresh = () => {
      if (document.visibilityState === 'visible') setToday(todayKST())
    }
    document.addEventListener('visibilitychange', refresh)
    window.addEventListener('focus', refresh)
    // 자정 직후에 넉넉히 1초 뒤 다시 계산한다. today가 바뀌면 이 타이머도 새로 건다
    const timer = window.setTimeout(() => setToday(todayKST()), msUntilNextKstMidnight() + 1000)
    return () => {
      document.removeEventListener('visibilitychange', refresh)
      window.removeEventListener('focus', refresh)
      window.clearTimeout(timer)
    }
  }, [today])
  return today
}

/** 장부를 바꾸는 뮤테이션. 성공하면 장부 쿼리를 모두 다시 불러온다 */
function useLedgerMutation<I, O>(mutationFn: (input: I) => Promise<O>) {
  const client = useQueryClient()
  return useMutation({
    mutationFn,
    onSuccess: () => client.invalidateQueries({ queryKey: ledgerKeys.all }),
  })
}

/** 그 달의 분배. 바꾸는 쪽은 모두 useLedgerMutation이라 저장하면 다시 읽는다 */
export function useAllocation(month: YearMonth) {
  return useQuery({
    queryKey: ledgerKeys.allocation(month),
    queryFn: () => ledger.allocationFor(month),
  })
}

/** 분배 시작(모든 줄 0원) */
export function useStartAllocation() {
  return useLedgerMutation((today: IsoDate) => ledger.startAllocation(today))
}

/** 그 달(이번 달·앞으로의 달)부터 적용할 분배 저장 */
export function useSaveAllocation() {
  return useLedgerMutation(
    ({ month, lines, today }: { month: YearMonth; lines: AllocationLine[]; today: IsoDate }) =>
      ledger.saveAllocation(month, lines, today),
  )
}

export function useCategoryReferences(id: string, enabled: boolean) {
  return useQuery({
    queryKey: ['ledger', 'category-references', id],
    queryFn: () => ledger.categoryReferences(id),
    enabled,
    staleTime: 0,
  })
}

/** 분류 삭제. 쓰는 데이터가 있으면 moveTo로 옮긴 뒤 지운다 */
export function useDeleteCategory() {
  return useLedgerMutation(({ id, moveTo }: { id: string; moveTo: string | null }) =>
    ledger.deleteCategory(id, moveTo),
  )
}

export function useCreateRecurring() {
  return useLedgerMutation((input: NewRecurringInput) =>
    ledger.createRecurringRule(input, todayKST()),
  )
}

/** 이미 적은 일반 내역을 반복으로 */
export function useMakeRecurring() {
  return useLedgerMutation(({ id, input }: { id: string; input: NewRecurringInput }) =>
    ledger.makeRecurring(id, input, todayKST()),
  )
}

/** '이 내역만 저장' */
export function useSaveOccurrence() {
  return useLedgerMutation(
    ({ ruleId, occurrenceDate, input }: { ruleId: string; occurrenceDate: IsoDate; input: TransactionInput }) =>
      ledger.saveOccurrence(ruleId, occurrenceDate, input),
  )
}

/** '이후 내역도 모두 바꾸기' */
export function useUpdateFromOccurrence() {
  return useLedgerMutation(
    ({ ruleId, occurrenceDate, content }: { ruleId: string; occurrenceDate: IsoDate; content: RuleContent }) =>
      ledger.updateFromOccurrence(ruleId, occurrenceDate, content),
  )
}

/** 그 회차부터 이후를 지우고 반복을 끝낸다 */
export function useDeleteFromOccurrence() {
  return useLedgerMutation(({ ruleId, occurrenceDate }: { ruleId: string; occurrenceDate: IsoDate }) =>
    ledger.deleteFromOccurrence(ruleId, occurrenceDate),
  )
}

/** '이 회차만 건너뛰기': 그 회차만 휴지통으로 보내고 반복은 이어 간다. 건너뛴 내역을 돌려준다(되돌리기에 쓴다) */
export function useSkipOccurrence() {
  return useLedgerMutation(({ ruleId, occurrenceDate }: { ruleId: string; occurrenceDate: IsoDate }) =>
    ledger.skipOccurrence(ruleId, occurrenceDate),
  )
}

export function useDeletePreview(ruleId: string, occurrenceDate: IsoDate, enabled: boolean) {
  return useQuery({
    queryKey: ['ledger', 'delete-preview', ruleId, occurrenceDate],
    queryFn: () => ledger.previewDeleteFrom(ruleId, occurrenceDate, todayKST()),
    enabled,
    staleTime: 0,
  })
}

export function useUpdateRule() {
  return useLedgerMutation(
    ({
      ruleId,
      ...change
    }: {
      ruleId: string
      content: RuleContent | null
      endMonth: YearMonth | null
      fixedCost: boolean
    }) => ledger.updateRule(ruleId, change, todayKST()),
  )
}

export function useEndRule() {
  return useLedgerMutation((ruleId: string) => ledger.endRule(ruleId, todayKST()))
}

/** 반복 내역에서 '자동 기록 끄기': 그 회차까지 남기고 끝낸다 */
export function useEndRuleAfter() {
  return useLedgerMutation(({ ruleId, occurrenceDate }: { ruleId: string; occurrenceDate: IsoDate }) =>
    ledger.endRuleAfter(ruleId, occurrenceDate, todayKST()),
  )
}

export function useRemoveRule() {
  return useLedgerMutation((ruleId: string) => ledger.removeRule(ruleId, todayKST()))
}

/** 자주 쓴 분류. 서버에 닿지 못하면 마지막으로 받은 것 */
export function useCategoryUsage() {
  return useQuery({
    queryKey: ledgerKeys.usage,
    queryFn: () => withOfflineCache(browserStorage(), 'usage', ledger.categoryUsage)(),
  })
}

/** 지금까지 쓴 결제수단. 서버에 닿지 못하면 마지막으로 받은 것 */
export function usePaymentMethods() {
  return useQuery({
    queryKey: ledgerKeys.paymentMethods,
    queryFn: () => withOfflineCache(browserStorage(), 'paymentMethods', ledger.paymentMethods)(),
  })
}

/**
 * 내역 저장. 새 내역(create)은 화면이 정한 id로 만든다: 응답만 못 받아 다시 보내도(보낼 줄) 서버에 하나만 생긴다.
 * 고치기(update)는 그 내역 id로
 */
export type SaveTransactionInput =
  | { kind: 'create'; id: string; input: TransactionInput }
  | { kind: 'update'; id: string; input: TransactionInput }

export function useSaveTransaction() {
  const client = useQueryClient()
  return useMutation({
    mutationFn: ({ kind, id, input }: SaveTransactionInput) =>
      kind === 'create' ? ledger.createTransaction(input, id) : ledger.updateTransaction(id, input),
    onSuccess: () => client.invalidateQueries({ queryKey: ledgerKeys.all }),
  })
}

export interface Outbox {
  /** 보낼 줄(넣은 순서) */
  items: OutboxItem[]
  /** 보내는 중인지('지금 보내기' 버튼) */
  flushing: boolean
  /** 줄에 넣는다. 같은 id면 그 자리에서 바꾸고 거절 문구를 지운다. 기기 저장소를 못 쓰면 false */
  put(id: string, input: TransactionInput): boolean
  /** 줄에서 뺀다('지우기') */
  remove(id: string): void
  /** 지금 보낸다. 이미 보내는 중이면 그 흐름에 맡긴다 */
  flush(): void
}

/**
 * 오프라인 입력의 보낼 줄(outbox.ts). 앱이 켜질 때·online·다시 보일 때·줄이 비지 않은 동안 30초마다 보내고,
 * 변경 알림(SSE)이 다시 붙을 때는 useServerEvents의 onConnected로 flush를 넘겨받아 보낸다.
 * 보낸 것이 있으면 장부 쿼리를 다시 불러온 뒤 줄을 다시 읽는다(서버 내역이 보일 때 보내기 전 줄이 사라지게).
 * 같은 브라우저의 다른 탭이 줄을 바꾸면(storage 이벤트) 따라 읽는다
 */
export function useOutbox(): Outbox {
  const client = useQueryClient()
  const [storage] = useState(browserStorage)
  const [items, setItems] = useState(() => readOutbox(storage))
  const [flushing, setFlushing] = useState(false)
  const refresh = useCallback(() => setItems(readOutbox(storage)), [storage])

  const flushOutbox = useMemo(
    () =>
      storage &&
      createOutboxFlusher({
        storage,
        send: (item) => ledger.createTransaction(item.input, item.id),
        onDone: (result) => {
          if (result.sent === 0) refresh()
          else void client.invalidateQueries({ queryKey: ledgerKeys.all }).finally(refresh)
        },
      }),
    [storage, client, refresh],
  )

  const flush = useCallback(() => {
    if (!flushOutbox || readOutbox(storage).length === 0) return
    setFlushing(true)
    void flushOutbox().finally(() => setFlushing(false))
  }, [flushOutbox, storage])

  useEffect(() => {
    if (!storage) return
    const stop = watchOutbox({
      flush,
      hasItems: () => readOutbox(storage).length > 0,
      win: window,
      page: document,
    })
    const onStorage = (event: StorageEvent) => {
      if (event.key === OUTBOX_KEY || event.key === null) refresh()
    }
    window.addEventListener('storage', onStorage)
    return () => {
      stop()
      window.removeEventListener('storage', onStorage)
    }
  }, [storage, flush, refresh])

  const put = useCallback(
    (id: string, input: TransactionInput) => {
      const ok = putInOutbox(storage, id, input)
      refresh()
      return ok
    },
    [storage, refresh],
  )

  const remove = useCallback(
    (id: string) => {
      removeFromOutbox(storage, id)
      refresh()
    },
    [storage, refresh],
  )

  return { items, flushing, put, remove, flush }
}

export function useCreateCategory() {
  const client = useQueryClient()
  return useMutation({
    mutationFn: (input: NewCategoryInput) => ledger.createCategory(input),
    onSuccess: () => client.invalidateQueries({ queryKey: ledgerKeys.all }),
  })
}

export function useUpdateCategory() {
  const client = useQueryClient()
  return useMutation({
    mutationFn: ({ id, patch }: { id: string; patch: CategoryPatch }) =>
      ledger.updateCategory(id, patch),
    onSuccess: () => client.invalidateQueries({ queryKey: ledgerKeys.all }),
  })
}

export function useDeleteTransaction() {
  const client = useQueryClient()
  return useMutation({
    mutationFn: (id: string) => ledger.deleteTransaction(id),
    onSuccess: () => client.invalidateQueries({ queryKey: ledgerKeys.all }),
  })
}

/** 휴지통(지운 내역, 지운 시각이 늦은 순서). 휴지통 화면이 열려 있을 때만 불러온다 */
export function useTrash() {
  return useQuery({ queryKey: ledgerKeys.trash, queryFn: ledger.listTrash })
}

/**
 * 모든 달 검색. query는 다듬은 검색어이고, 비었으면 부르지 않는다.
 * 예정 판정은 서버가 서버의 오늘로 한다(today는 쿼리 키에만 넣어, 자정을 넘기면 다시 불러온다).
 * 검색어를 바꾸는 동안에는 앞 결과를 그대로 두어 목록이 깜빡이지 않게 한다
 */
export function useSearchEntries(query: string, today: IsoDate) {
  return useQuery({
    queryKey: ledgerKeys.search(query, today),
    queryFn: () => ledger.searchEntries(query, today),
    enabled: query !== '',
    placeholderData: keepPreviousData,
  })
}

/**
 * 통계 탭의 최근 6개월(end와 그 앞 5개월) 수입·지출 합계. 예정 판정은 서버가 서버의 오늘로 한다
 * (today는 쿼리 키에만 넣어, 자정을 넘기면 다시 불러온다). 달을 바꾸는 동안에는 앞 그래프를 그대로 둔다
 */
export function useMonthTotals(end: YearMonth, today: IsoDate) {
  return useQuery({
    queryKey: ledgerKeys.monthTotals(end, today),
    queryFn: () => ledger.monthTotals(end),
    placeholderData: keepPreviousData,
  })
}

/** 고른 내역을 한 번에 휴지통으로 */
export function useDeleteTransactions() {
  return useLedgerMutation((ids: string[]) => ledger.deleteTransactions(ids))
}

/**
 * 붙여넣기 초안 맞춰 보기(추천 분류·중복·취소 원래 내역). '해석하기'를 누를 때 한 번 부른다.
 * 읽기만 하므로 장부 쿼리를 다시 불러오지 않는다. 보내는 것은 해석 결과뿐이다(원문은 화면에만 둔다)
 */
export function useLookupDrafts() {
  return useMutation({ mutationFn: (items: DraftQuery[]) => ledger.lookupDrafts(items) })
}

/** 붙여넣기 초안 한 번에 저장: 새 내역·원래 내역 휴지통·금액 줄이기. 만든 내역을 돌려준다 */
export function useApplyDrafts() {
  return useLedgerMutation((input: DraftsApply) => ledger.applyDrafts(input))
}

/** 휴지통 비우기(실제 삭제) */
export function useEmptyTrash() {
  return useLedgerMutation<void, void>(() => ledger.emptyTrash())
}

/** 휴지통에서 되살리기. 방금 지운 것 되돌리기와 휴지통 화면이 같이 쓴다 */
export function useRestoreTransactions() {
  return useLedgerMutation((ids: string[]) => ledger.restoreTransactions(ids))
}

/**
 * 이 기기 브라우저 저장소에 남은 옛 기록을 서버로 옮긴다(옛 기록 옮기기 배너).
 * 결과는 moved(서버가 넣은 개수), conflict(서버에 이미 기록이 있어 옮기지 않음),
 * rejected(옮길 수 없는 기록이라 서버가 400으로 거절, 서버 문구를 담음)
 */
export function useMoveLocalRecords(storage: MoveStorage) {
  return useLedgerMutation((records: LocalRecords) =>
    moveLocalRecords(storage, ledger.importState, records),
  )
}

/**
 * 서버의 변경 알림(SSE)을 듣고, 바뀌었다고 하면 장부 쿼리를 모두 다시 불러온다.
 * 앱이 다시 보일 때마다 연결을 새로 열고 장부 쿼리를 다시 불러온다(백그라운드에서 얼어 있던 연결 대신).
 * onConnected는 연결이 열릴 때마다(다시 붙을 때 포함) 부른다. 보낼 줄을 보내는 데 쓴다
 */
export function useServerEvents(client: QueryClient, onConnected?: () => void) {
  // 연결을 새로 열지 않고 최신 함수를 부르게 한다
  const connected = useRef(onConnected)
  useEffect(() => {
    connected.current = onConnected
  }, [onConnected])
  useEffect(
    () =>
      watchServerEvents(
        () => new EventSource(EVENTS_URL),
        () => void client.invalidateQueries({ queryKey: ledgerKeys.all }),
        document,
        () => connected.current?.(),
      ),
    [client],
  )
}
