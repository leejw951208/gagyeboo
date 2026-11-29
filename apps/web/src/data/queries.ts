import { useMutation, useQuery, useQueryClient, type QueryClient } from '@tanstack/react-query'
import { useEffect, useMemo, useState } from 'react'
import { todayKST, type IsoDate, type YearMonth } from '../lib/date'
import { STORAGE_KEY, createLocalLedger, type StorageLike } from './localLedger'
import type {
  Category,
  CategoryPatch,
  NewCategoryInput,
  NewRecurringInput,
  RuleContent,
  TransactionInput,
} from './types'

// 데이터는 모두 TanStack Query로 읽는다. 지금은 브라우저 저장소를 쓰지만,
// API가 생기면 ledger 구현만 fetch로 바꾸고 이 훅들은 그대로 쓴다.

class MemoryStorage implements StorageLike {
  private data = new Map<string, string>()
  getItem(key: string) {
    return this.data.get(key) ?? null
  }
  setItem(key: string, value: string) {
    this.data.set(key, value)
  }
}

function pickStorage(): { storage: StorageLike; persistent: boolean } {
  try {
    const probe = `${STORAGE_KEY}:probe`
    window.localStorage.setItem(probe, '1')
    window.localStorage.removeItem(probe)
    return { storage: window.localStorage, persistent: true }
  } catch {
    // 사생활 보호 모드 등에서 저장소를 막으면 탭을 닫을 때까지만 기억한다
    return { storage: new MemoryStorage(), persistent: false }
  }
}

const picked = pickStorage()
const ledger = createLocalLedger(picked.storage)

/** 브라우저가 기록을 저장할 수 있는지 */
export const isPersistent = picked.persistent

export const ledgerKeys = {
  all: ['ledger'] as const,
  categories: ['ledger', 'categories'] as const,
  entries: (month: YearMonth, today: IsoDate) => ['ledger', 'entries', month, today] as const,
  recurring: ['ledger', 'recurring'] as const,
  usage: ['ledger', 'category-usage'] as const,
  paymentMethods: ['ledger', 'payment-methods'] as const,
}

export function useCategories() {
  const query = useQuery({ queryKey: ledgerKeys.categories, queryFn: ledger.listCategories })
  const byId = useMemo(
    () => new Map<string, Category>((query.data ?? []).map((c) => [c.id, c])),
    [query.data],
  )
  return { ...query, byId }
}

/** 그 달의 내역과 예정 반복 회차. today가 바뀌면(자정을 넘겨 다시 열면) 예정 판정도 다시 한다 */
export function useMonthEntries(month: YearMonth, today: IsoDate) {
  return useQuery({
    queryKey: ledgerKeys.entries(month, today),
    queryFn: () => ledger.listMonthEntries(month, today),
  })
}

export function useRecurringRules() {
  return useQuery({ queryKey: ledgerKeys.recurring, queryFn: ledger.listRecurringRules })
}

/** 한국 시간 오늘. 앱이 다시 화면에 나타나면 다시 계산한다 */
export function useToday(): IsoDate {
  const [today, setToday] = useState(() => todayKST())
  useEffect(() => {
    const refresh = () => {
      if (document.visibilityState === 'visible') setToday(todayKST())
    }
    document.addEventListener('visibilitychange', refresh)
    window.addEventListener('focus', refresh)
    return () => {
      document.removeEventListener('visibilitychange', refresh)
      window.removeEventListener('focus', refresh)
    }
  }, [])
  return today
}

/**
 * 날짜가 지난 반복 회차를 채운다. 앱이 뜰 때와 날짜가 바뀌어 다시 보일 때 돈다.
 * 서버가 생기면 서버 스케줄러가 맡고, 이 훅은 SSE 무효화로 바뀐다.
 */
export function useRecurringCatchUp(today: IsoDate) {
  const client = useQueryClient()
  useEffect(() => {
    let cancelled = false
    void ledger.runRecurring(today).then((created) => {
      if (!cancelled && created > 0) void client.invalidateQueries({ queryKey: ledgerKeys.all })
    })
    return () => {
      cancelled = true
    }
  }, [client, today])
}

/** 장부를 바꾸는 뮤테이션. 성공하면 장부 쿼리를 모두 다시 불러온다 */
function useLedgerMutation<I, O>(mutationFn: (input: I) => Promise<O>) {
  const client = useQueryClient()
  return useMutation({
    mutationFn,
    onSuccess: () => client.invalidateQueries({ queryKey: ledgerKeys.all }),
  })
}

export function useCreateRecurring() {
  return useLedgerMutation((input: NewRecurringInput) =>
    ledger.createRecurringRule(input, todayKST()),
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

/**
 * 다른 탭에서 기록이 바뀌면 다시 불러온다.
 * 서버가 생기면 이 자리에서 SSE 변경 이벤트를 받아 같은 방식으로 무효화한다.
 */
export function useCrossTabSync(client: QueryClient) {
  useEffect(() => {
    const onStorage = (event: StorageEvent) => {
      if (event.key === STORAGE_KEY) client.invalidateQueries({ queryKey: ledgerKeys.all })
    }
    window.addEventListener('storage', onStorage)
    return () => window.removeEventListener('storage', onStorage)
  }, [client])
}
