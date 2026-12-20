import type { StorageLike } from './localLedger'

// 넓은 화면 오른쪽 열에서 마지막으로 고른 칸(분배·통계)을 기기 저장소(localStorage)에 둔다.
// 기기마다 따로다. 저장소 접근은 모두 try/catch로 감싸, 못 쓰면 분배로 시작한다

/** 오른쪽 열에서 고른 칸을 두는 키 */
export const SIDE_PANEL_KEY = 'gagyeboo:side-panel'

export type SidePanel = 'allocation' | 'stats'

/** 마지막으로 고른 칸. 없거나 못 읽거나 목록 밖 값이면 분배 */
export function readSidePanel(storage: StorageLike | null): SidePanel {
  if (!storage) return 'allocation'
  try {
    return storage.getItem(SIDE_PANEL_KEY) === 'stats' ? 'stats' : 'allocation'
  } catch {
    return 'allocation'
  }
}

/** 고른 칸을 기억한다. 못 적어도(막힘·가득 참) 오류를 내지 않는다 */
export function writeSidePanel(storage: StorageLike | null, panel: SidePanel): void {
  if (!storage) return
  try {
    storage.setItem(SIDE_PANEL_KEY, panel)
  } catch {
    // 다음에 열 때 분배(또는 전에 기억한 칸)로 시작할 뿐이다
  }
}
