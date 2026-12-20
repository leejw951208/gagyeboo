import { DEFAULT_OWNER, isInMonth, type MonthEntry, type YearMonth } from '@gagyeboo/shared/ledger'
import type { OutboxItem } from '../data/outbox'

// 보내기 전 내역: 보낼 줄(data/outbox.ts)에 있는 새 내역을 그 날짜의 달 목록·달력에 보이게 하는 표시용 내역.
// 합계(일별·월 요약·분배·통계·알림·거른 요약)에는 넣지 않는다. 서버에 들어간 것만 세고, 보내지면 바로 합계에 들어간다.
// 월 요약·분배·통계·알림은 서버 내역만 받으므로 여기 내역이 닿지 않고, 목록·달력·거른 요약은 countsInTotals로 뺀다

export interface PendingEntry extends MonthEntry {
  /** 보내기 전 표시. error는 서버가 거절한 문구(없으면 null) */
  pending: { error: string | null }
}

export function isPendingEntry(entry: MonthEntry): entry is PendingEntry {
  return 'pending' in entry
}

/** 합계에 넣는 내역인지: 예정(날짜가 오기 전의 반복 회차)도 보내기 전도 아닌 것 */
export const countsInTotals = (entry: MonthEntry) => !entry.planned && !isPendingEntry(entry)

/** 서버가 저장할 때처럼 앞뒤 공백을 빼고, 비면 null(화면에 빈 조각이 보이지 않게) */
const trimmed = (value: string | null | undefined) => value?.trim() || null

/** 보낼 줄의 내역 하나를 목록에 보일 내역 모양으로 */
export function toPendingEntry(item: OutboxItem): PendingEntry {
  const { input } = item
  return {
    id: item.id,
    type: input.type,
    amount: input.amount,
    date: input.date,
    categoryId: input.categoryId,
    paymentMethod: trimmed(input.paymentMethod),
    memo: trimmed(input.memo),
    merchant: trimmed(input.merchant),
    // 몫을 담지 않은 줄(몫 칸이 생기기 전에 넣은 것)은 서버가 만들 때처럼 공용
    owner: input.owner ?? DEFAULT_OWNER,
    // 합계 제외 칸이 생기기 전에 넣은 줄은 서버가 만들 때처럼 합계에 넣음. 수입은 늘 꺼짐
    excludeFromTotal: input.type === 'expense' && input.excludeFromTotal === true,
    recurringRuleId: null,
    occurrenceDate: null,
    createdAt: item.queuedAt,
    updatedAt: item.queuedAt,
    deletedAt: null,
    planned: false,
    pending: { error: item.error },
  }
}

/**
 * 그 달에 보일 보내기 전 내역(줄 순서). 서버 목록(saved)에 같은 id가 이미 있으면
 * (보냈는데 아직 줄에서 빼지 못했거나 다시 불러오기 전) 두 번 보이지 않게 뺀다
 */
export function pendingEntries(
  items: readonly OutboxItem[],
  month: YearMonth,
  saved: readonly MonthEntry[],
): PendingEntry[] {
  const savedIds = new Set(saved.map((e) => e.id))
  return items.filter((i) => isInMonth(i.input.date, month) && !savedIds.has(i.id)).map(toPendingEntry)
}
