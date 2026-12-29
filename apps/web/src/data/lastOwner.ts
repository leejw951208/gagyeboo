import { DEFAULT_OWNER, ownerChoices, type Owner, type Person } from '@gagyeboo/shared/ledger'
import type { StorageLike } from './localLedger'

// 새 내역의 '누구 몫' 처음 값: 이 기기에서 마지막으로 고른 몫을 기기 저장소(localStorage)에 둔다.
// 기기마다 따로다(각자 폰에서 적을 때 매번 바꾸지 않게). iOS 홈 화면 앱과 Safari는 저장소가 따로라 따로 기억한다.
// 저장소 접근은 모두 try/catch로 감싸, 저장소를 못 쓰면 공용으로 시작한다

/** 마지막으로 고른 몫을 두는 키 */
export const LAST_OWNER_KEY = 'gagyeboo:last-owner'

/** 마지막으로 고른 몫. 없거나 못 읽거나, 목록에 없는(뺀) 사람이면 공용 */
export function readLastOwner(storage: StorageLike | null, people: readonly Person[]): Owner {
  if (!storage) return DEFAULT_OWNER
  try {
    const value = storage.getItem(LAST_OWNER_KEY)
    return value !== null && ownerChoices(people).includes(value) ? value : DEFAULT_OWNER
  } catch {
    return DEFAULT_OWNER
  }
}

/** 고른 몫을 기억한다(새 내역 저장에 성공했을 때). 못 적어도(막힘·가득 참) 오류를 내지 않는다 */
export function writeLastOwner(storage: StorageLike | null, owner: Owner): void {
  if (!storage) return
  try {
    storage.setItem(LAST_OWNER_KEY, owner)
  } catch {
    // 다음 새 내역이 공용(또는 전에 기억한 몫)으로 시작할 뿐이다
  }
}
