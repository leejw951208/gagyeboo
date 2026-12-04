import {
  msUntilNextKstMidnight,
  todayKST,
  type AllocationGroupInput,
  type Category,
  type CategoryPatch,
  type DraftQuery,
  type DraftsApply,
  type IsoDate,
  type NewCategoryInput,
  type NewRecurringInput,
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
import { useEffect, useMemo, useState } from 'react'
import { createApiLedger } from './apiLedger'
import { moveLocalRecords, type LocalRecords, type MoveStorage } from './moveLocal'
import { EVENTS_URL, watchServerEvents } from './serverEvents'

// 데이터는 모두 TanStack Query로 서버 장부 API에서 읽는다(apiLedger.ts).
// 다른 기기가 바꾸면 서버의 변경 알림(SSE)을 받아 다시 불러온다(useServerEvents).

const ledger = createApiLedger()

export const ledgerKeys = {
  all: ['ledger'] as const,
  categories: ['ledger', 'categories'] as const,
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
  const query = useQuery({ queryKey: ledgerKeys.categories, queryFn: ledger.listCategories })
  const byId = useMemo(
    () => new Map<string, Category>((query.data ?? []).map((c) => [c.id, c])),
    [query.data],
  )
  return { ...query, byId }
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

/** 기본 항목으로 분배 시작 */
export function useStartAllocation() {
  return useLedgerMutation((today: IsoDate) => ledger.startAllocation(today))
}

/** 이번 달부터 적용할 분배 저장 */
export function useSaveAllocation() {
  return useLedgerMutation(
    ({ groups, today }: { groups: AllocationGroupInput[]; today: IsoDate }) =>
      ledger.saveAllocation(groups, today),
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
    ({ ruleId, content, endMonth }: { ruleId: string; content: RuleContent | null; endMonth: YearMonth | null }) =>
      ledger.updateRule(ruleId, { content, endMonth }, todayKST()),
  )
}

export function useEndRule() {
  return useLedgerMutation((ruleId: string) => ledger.endRule(ruleId, todayKST()))
}

/** 반복 내역에서 '반복 끄기': 그 회차까지 남기고 끝낸다 */
export function useEndRuleAfter() {
  return useLedgerMutation(({ ruleId, occurrenceDate }: { ruleId: string; occurrenceDate: IsoDate }) =>
    ledger.endRuleAfter(ruleId, occurrenceDate, todayKST()),
  )
}

export function useRemoveRule() {
  return useLedgerMutation((ruleId: string) => ledger.removeRule(ruleId, todayKST()))
}

export function useCategoryUsage() {
  return useQuery({ queryKey: ledgerKeys.usage, queryFn: ledger.categoryUsage })
}

export function usePaymentMethods() {
  return useQuery({ queryKey: ledgerKeys.paymentMethods, queryFn: ledger.paymentMethods })
}

export function useSaveTransaction() {
  const client = useQueryClient()
  return useMutation({
    mutationFn: ({ id, input }: { id: string | null; input: TransactionInput }) =>
      id === null ? ledger.createTransaction(input) : ledger.updateTransaction(id, input),
    onSuccess: () => client.invalidateQueries({ queryKey: ledgerKeys.all }),
  })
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
 */
export function useServerEvents(client: QueryClient) {
  useEffect(
    () =>
      watchServerEvents(
        () => new EventSource(EVENTS_URL),
        () => void client.invalidateQueries({ queryKey: ledgerKeys.all }),
        document,
      ),
    [client],
  )
}
