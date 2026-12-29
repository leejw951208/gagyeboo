import type { Category, Person } from '@gagyeboo/shared/ledger'
import { isConnectionError } from './apiLedger'
import type { StorageLike } from './localLedger'

// 기기에 둔 목록. 서버(집 맥)에 닿지 못해도 기록 시트를 쓸 수 있게(오프라인 입력),
// 마지막으로 받은 분류 목록·사람 목록·결제수단 목록·자주 쓴 분류를 기기 저장소(localStorage)에 둔다.
// 받을 때마다 덮어쓰고, 연결 오류일 때만 꺼내 쓴다. 한 번도 받은 적 없는 기기는 연결 오류 그대로다.
// iOS 홈 화면 앱과 Safari는 저장소가 따로라 따로 둔다. 저장소 접근은 모두 try/catch

/** 기기에 둔 목록의 키 */
export const OFFLINE_CACHE_KEY = 'gagyeboo:offline-cache'

export interface OfflineCache {
  categories?: Category[]
  people?: Person[]
  paymentMethods?: string[]
  /** 분류별 사용 횟수(자주 쓴 분류가 앞에 오게) */
  usage?: Record<string, number>
}

const isPlainObject = (v: unknown): v is Record<string, unknown> =>
  typeof v === 'object' && v !== null && !Array.isArray(v)

/** 칸마다 모양을 본다. 모양이 다른 칸은 없는 것으로 */
function clean(value: unknown): OfflineCache {
  if (!isPlainObject(value)) return {}
  const cache: OfflineCache = {}
  const { categories, people, paymentMethods, usage } = value
  if (Array.isArray(categories) && categories.every(isPlainObject)) {
    cache.categories = categories as unknown as Category[]
  }
  if (Array.isArray(people) && people.every(isPlainObject)) {
    cache.people = people as unknown as Person[]
  }
  if (Array.isArray(paymentMethods) && paymentMethods.every((p) => typeof p === 'string')) {
    cache.paymentMethods = paymentMethods
  }
  if (isPlainObject(usage) && Object.values(usage).every((n) => typeof n === 'number')) {
    cache.usage = usage as Record<string, number>
  }
  return cache
}

/** 기기에 둔 목록. 없거나 깨졌거나 저장소를 못 쓰면 빈 것 */
export function readOfflineCache(storage: StorageLike | null): OfflineCache {
  if (!storage) return {}
  try {
    const raw = storage.getItem(OFFLINE_CACHE_KEY)
    return raw === null ? {} : clean(JSON.parse(raw))
  } catch {
    return {}
  }
}

function writeOfflineCache<K extends keyof OfflineCache>(
  storage: StorageLike | null,
  key: K,
  value: NonNullable<OfflineCache[K]>,
) {
  if (!storage) return
  try {
    storage.setItem(OFFLINE_CACHE_KEY, JSON.stringify({ ...readOfflineCache(storage), [key]: value }))
  } catch {
    // 못 적어도(막힘·가득 참) 서버에서 받은 것은 그대로 쓴다
  }
}

/**
 * 서버에서 받는 함수를 감싼다: 받으면 기기에 두고 그대로 돌려주고,
 * 연결 오류면 기기에 둔 것을 돌려준다(없으면 연결 오류 그대로). 서버가 답한 오류는 그대로 던진다
 */
export function withOfflineCache<K extends keyof OfflineCache>(
  storage: StorageLike | null,
  key: K,
  load: () => Promise<NonNullable<OfflineCache[K]>>,
): () => Promise<NonNullable<OfflineCache[K]>> {
  return async () => {
    try {
      const value = await load()
      writeOfflineCache(storage, key, value)
      return value
    } catch (error) {
      if (isConnectionError(error)) {
        const cached = readOfflineCache(storage)[key]
        if (cached !== undefined) return cached as NonNullable<OfflineCache[K]>
      }
      throw error
    }
  }
}
