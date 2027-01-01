import {
  DEFAULT_OWNER,
  excludedCategoryIds,
  readAllocationLines,
  type Allocation,
  type Category,
  type LedgerState,
  type LegacyAllocationGroup,
  type TransactionType,
} from '@gagyeboo/shared/ledger'

// 서버에 붙기 전에 장부를 두던 브라우저 저장소(localStorage). 이제 장부는 서버에 있고,
// 여기는 이 기기에 남은 옛 장부를 읽는 일만 한다(옛 기록 옮기기, moveLocal.ts).

export const STORAGE_KEY = 'gagyeboo:v1'

export interface StorageLike {
  getItem(key: string): string | null
  setItem(key: string, value: string): void
}

/** 옛 장부의 기본 분류 id. 'expense-1'처럼 저장해 왔다(서버로 옮기면 새 uuid로 바뀐다) */
export const localCategoryId = (type: TransactionType, index: number) => `${type}-${index + 1}`

/** 저장소에 있던 그대로의 장부. 분배는 예전 모양(분류를 묶던 항목)일 수 있다 */
type StoredLedger = Omit<LedgerState, 'allocations' | 'people'> & {
  allocations?: (Allocation | Pick<Allocation, 'from'> & { groups: LegacyAllocationGroup[] })[]
}

function isLedgerState(value: unknown): value is StoredLedger {
  const v = value as StoredLedger | null
  return (
    typeof v === 'object' &&
    v !== null &&
    v.version === 1 &&
    Array.isArray(v.categories) &&
    Array.isArray(v.transactions) &&
    // 반복 항목 칸 하나가 비정상이라고 장부 전체를 버리지 않는다. normalize가 []로 채운다
    (v.recurringRules == null || Array.isArray(v.recurringRules)) &&
    (v.allocations == null || Array.isArray(v.allocations))
  )
}

/**
 * 예전 데이터를 지금 모양으로 맞춘다. 반복 기능 이전 데이터에는 없는 필드를 채우고,
 * 없앤 숨기기 칸(hidden)은 걷어 낸다. 숨긴 분류는 되살릴 방법이 없으니 모두 보이게 된다.
 * 브라우저 저장소 시절에는 분류 아이콘·색·한도와 내역의 가맹점이 없었다(= 기본 모양·한도 없음·가맹점 없음, null).
 * 내역과 반복 이력의 누구 몫도 없었다(= 공용).
 * 분배는 예전 모양(분류를 묶던 항목)이었다. 이 장부의 합계 제외 분류로 줄 모양으로 바꿔 읽는다(readAllocationLines).
 * 고정 줄 전의 네 줄로 남은 분배도 같은 함수로 읽어 고정 줄을 0원으로 채운다.
 */
function normalize(state: StoredLedger): LedgerState {
  const categories = state.categories.map(
    ({ hidden: _hidden, ...c }: Category & { hidden?: boolean }) => ({
      ...c,
      icon: c.icon ?? null,
      color: c.color ?? null,
      monthlyLimit: c.monthlyLimit ?? null,
    }),
  )
  const excludedIds = excludedCategoryIds(categories)
  return {
    ...state,
    categories,
    // 사람 목록은 서버에만 있다
    people: [],
    recurringRules: (state.recurringRules ?? []).map((r) => ({
      ...r,
      fixedCost: false,
      skippedDates: [],
      values: r.values.map((v) => ({
        ...v,
        owner: v.owner ?? DEFAULT_OWNER,
        excludeFromTotal: v.excludeFromTotal ?? false,
      })),
    })),
    allocations: (state.allocations ?? []).map((a) => ({
      from: a.from,
      lines: readAllocationLines('lines' in a ? a.lines : a.groups, excludedIds),
    })),
    transactions: state.transactions.map((t) => ({
      ...t,
      recurringRuleId: t.recurringRuleId ?? null,
      occurrenceDate: t.occurrenceDate ?? null,
      merchant: t.merchant ?? null,
      owner: t.owner ?? DEFAULT_OWNER,
      excludeFromTotal: t.excludeFromTotal ?? false,
    })),
  }
}

/** 저장소에 있던 값(STORAGE_KEY)을 지금 모양의 장부로 읽는다. 깨졌거나 모양이 다르면 null */
export function readLocalLedger(raw: string): LedgerState | null {
  try {
    const parsed: unknown = JSON.parse(raw)
    return isLedgerState(parsed) ? normalize(parsed) : null
  } catch {
    return null
  }
}
