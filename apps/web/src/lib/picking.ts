import type { MonthEntry } from '@gagyeboo/shared/ledger'

// 내역 목록에서 여러 건을 골라 지우기. 예정(날짜가 오기 전의 반복 회차)은 저장된 내역이 아니라 고를 수 없다

/** 고르기를 시작할 수 있는지: 고를 수 있는(예정이 아닌) 내역이 하나라도 있으면 */
export function canPick(entries: readonly MonthEntry[]): boolean {
  return entries.some((e) => !e.planned)
}

/** 누른 내역을 고르거나 푼다. 예정 내역은 그대로 둔다 */
export function togglePick(picked: ReadonlySet<string>, entry: MonthEntry): ReadonlySet<string> {
  if (entry.planned) return picked
  const next = new Set(picked)
  if (next.has(entry.id)) next.delete(entry.id)
  else next.add(entry.id)
  return next
}

/**
 * 지울 id. 고른 것 중 지금 목록에 있는 예정이 아닌 내역만, 목록 순서대로.
 * 고르는 동안 다른 기기가 지우거나 다른 달로 옮겨 목록에서 사라진 내역은 보이지 않으니 지우지 않는다(개수도 보이는 것만 센다)
 */
export function pickedIds(entries: readonly MonthEntry[], picked: ReadonlySet<string>): string[] {
  return entries.filter((e) => !e.planned && picked.has(e.id)).map((e) => e.id)
}
