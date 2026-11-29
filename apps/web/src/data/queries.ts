import { useMutation, useQuery, useQueryClient, type QueryClient } from '@tanstack/react-query'
import { useEffect, useMemo } from 'react'
import type { YearMonth } from '../lib/date'
import { STORAGE_KEY, createLocalLedger, type StorageLike } from './localLedger'
import type { Category, CategoryPatch, NewCategoryInput, TransactionInput } from './types'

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
  transactions: (month: YearMonth) => ['ledger', 'transactions', month] as const,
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

export function useTransactions(month: YearMonth) {
  return useQuery({
    queryKey: ledgerKeys.transactions(month),
    queryFn: () => ledger.listTransactions(month),
  })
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
