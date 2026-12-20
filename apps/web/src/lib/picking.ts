import { isVirtualEntry, type MonthEntry } from '@gagyeboo/shared/ledger'
import { isPendingEntry } from './pending'

// 내역 목록에서 여러 건을 골라 지우기. 계산한 예정 회차(아직 저장되지 않은 반복 회차)와 보내기 전 내역(보낼 줄)은
// 서버에 저장된 내역이 아니라 고를 수 없다. 날짜가 오기 전이라 예정인 저장된 내역(직접 적은 것, 미리 고친 회차)은 고를 수 있다

/** 고를 수 있는 내역: 서버에 저장된 것 */
export const isPickable = (entry: MonthEntry) => !isVirtualEntry(entry) && !isPendingEntry(entry)

/** 고르기를 시작할 수 있는지: 고를 수 있는 내역이 하나라도 있으면 */
export function canPick(entries: readonly MonthEntry[]): boolean {
  return entries.some(isPickable)
}

/** 누른 내역을 고르거나 푼다. 고를 수 없는 내역은 그대로 둔다 */
export function togglePick(picked: ReadonlySet<string>, entry: MonthEntry): ReadonlySet<string> {
  if (!isPickable(entry)) return picked
  const next = new Set(picked)
  if (next.has(entry.id)) next.delete(entry.id)
  else next.add(entry.id)
  return next
}

/**
 * 지울 id. 고른 것 중 지금 목록에 있는 고를 수 있는 내역만, 목록 순서대로.
 * 고르는 동안 다른 기기가 지우거나 다른 달로 옮겨 목록에서 사라진 내역은 보이지 않으니 지우지 않는다(개수도 보이는 것만 센다)
 */
export function pickedIds(entries: readonly MonthEntry[], picked: ReadonlySet<string>): string[] {
  return entries.filter((e) => isPickable(e) && picked.has(e.id)).map((e) => e.id)
}
