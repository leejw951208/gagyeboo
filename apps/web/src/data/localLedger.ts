import { DEFAULT_OWNER, type Category, type LedgerState, type TransactionType } from '@gagyeboo/shared/ledger'

// 서버에 붙기 전에 장부를 두던 브라우저 저장소(localStorage). 이제 장부는 서버에 있고,
// 여기는 이 기기에 남은 옛 장부를 읽는 일만 한다(옛 기록 옮기기, moveLocal.ts).

export const STORAGE_KEY = 'gagyeboo:v1'

export interface StorageLike {
  getItem(key: string): string | null
  setItem(key: string, value: string): void
}

/** 옛 장부의 기본 분류 id. 'expense-1'처럼 저장해 왔다(서버로 옮기면 새 uuid로 바뀐다) */
export const localCategoryId = (type: TransactionType, index: number) => `${type}-${index + 1}`

function isLedgerState(value: unknown): value is LedgerState {
  const v = value as LedgerState | null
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
 * 분배 항목의 하루 금액 보기(daily)도 없었다. 값 없이 두면 서버·화면이 예전 분배처럼 읽는다.
 */
function normalize(state: LedgerState): LedgerState {
  return {
    ...state,
    categories: state.categories.map(
      ({ hidden: _hidden, ...c }: Category & { hidden?: boolean }) => ({
        ...c,
        icon: c.icon ?? null,
        color: c.color ?? null,
        monthlyLimit: c.monthlyLimit ?? null,
      }),
    ),
    recurringRules: (state.recurringRules ?? []).map((r) => ({
      ...r,
      values: r.values.map((v) => ({ ...v, owner: v.owner ?? DEFAULT_OWNER })),
    })),
    allocations: state.allocations ?? [],
    transactions: state.transactions.map((t) => ({
      ...t,
      recurringRuleId: t.recurringRuleId ?? null,
      occurrenceDate: t.occurrenceDate ?? null,
      merchant: t.merchant ?? null,
      owner: t.owner ?? DEFAULT_OWNER,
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
