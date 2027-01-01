import { excludedCategoryIds, lineForEntry } from './allocation.js'
import { limitStatus } from './categoryLimit.js'
import { isInMonth, kstStartOfDay, monthOf, type IsoDate } from './date.js'
import { formatWon } from './money.js'
import { fixedCostRuleIds, isOwnerLine, ownerLabel } from './owner.js'
import type { Allocation, Category, Person, RecurringRule, Transaction } from './types.js'

// 앱 안 알림(docs/superpowers/specs/2026-12-04-in-app-alerts-design.md).
// 알림을 따로 저장하지 않고, 화면이 이미 가진 이번 달 데이터(내역·반복·분류 한도·분배)에서 계산한다.
// 내역을 지우거나 고치면 알림도 지금 데이터대로 다시 계산된다(사라질 수 있다)

/** 알림 목록에 두는 최대 개수(늦은 것부터) */
export const MONTH_ALERTS_MAX = 50

export interface MonthAlert {
  /** 목록 key. 자동 기록은 내역 id, 한도·계획은 분류 id·분배 줄과 단계로 만든다 */
  key: string
  /** recorded: 반복 자동 기록, near: 한도·계획의 80%, full: 한도·계획에 닿음(딱 맞음·넘음) */
  kind: 'recorded' | 'near' | 'full'
  /** 알림 시각(ISO). 자동 기록은 그 내역의 저장 시각, 80%·100%는 처음 닿게 한 내역의 저장 시각 */
  at: string
  message: string
  /** 자동 기록된 내역의 분류(뱃지에 쓴다). 한도·계획 알림은 null */
  categoryId: string | null
}

export interface MonthAlertsInput {
  /** 이번 달 내역(예정 포함, 화면의 월 목록 그대로) */
  entries: readonly (Transaction & { planned?: boolean })[]
  categories: readonly Category[]
  /** 사람 목록. 예산 알림의 이름에 쓴다 */
  people: readonly Person[]
  /** 지금 있는 반복 항목. 지워져 연결만 남은 내역은 일반 내역으로 본다(자동 기록 알림, 분배의 고정 줄) */
  rules: readonly Pick<RecurringRule, 'id' | 'createdAt' | 'fixedCost'>[]
  /** 이번 달 분배. 없으면 계획 알림이 없다 */
  allocation: Allocation | null
  /** 한국 시간 오늘. 이번 달은 오늘이 든 달 */
  today: IsoDate
}

type Entry = MonthAlertsInput['entries'][number]

/** 같은 시각이면 앞에 둘 순서: 그 내역이 기록되고(자동 기록) 나서 80%, 100%에 닿았으므로 늦은 일부터 */
const SAME_TIME_ORDER: Record<MonthAlert['kind'], number> = { full: 0, near: 1, recorded: 2 }

/**
 * 이번 달 알림. 시각이 늦은 순서로 최대 MONTH_ALERTS_MAX개.
 * - 반복 자동 기록: 살아 있는 반복 항목의 회차 중 날짜가 오늘 이하이고, 서버가 그 회차를 채운 것.
 *   채우기는 회차 날짜(한국 시간 0시)가 된 뒤에만 하므로 저장 시각이 회차 날짜 0시 이후여야 한다
 *   ('이 내역만'으로 날짜를 옮겨도 회차 날짜로 본다). 미리 고쳐 둔 예정 회차(회차 날짜 전에 저장)와
 *   일반 내역을 반복으로 바꾼 첫 회차(반복 항목보다 먼저 저장)는 사람이 적은 것이라 빠진다.
 * - 분류 한도·분배 계획 80%·100%: 이번 달 기록된 지출을 저장 시각 순으로 더해 가다 처음 닿은 내역의 저장 시각.
 *   80%·100% 판단은 분류별 지출 화면과 같은 limitStatus를 쓴다. 한 내역으로 80% 아래에서 100%에 닿으면 100%만 알린다.
 *   지출 1건 합계 제외 내역은 분류 한도(monthLimitStatuses와 같다)에도 분배 줄에도 세지 않는다.
 *   분배 줄에 넣는 지출은 분배 칸과 같은 lineForEntry로 고른다(합계 제외 분류는 저축·투자,
 *   고정비로 표시한 공용 몫 반복의 회차는 고정, 나머지는 누구 몫 줄).
 *   계획 알림은 공용·사람 줄만 낸다. 고정 줄(반복으로 정해진 돈이라 매달 같은 알림이 된다)과
 *   저축·투자 줄은 알림을 내지 않는다.
 */
export function monthAlerts({
  entries,
  categories,
  people,
  rules,
  allocation,
  today,
}: MonthAlertsInput): MonthAlert[] {
  const month = monthOf(today)
  const thisMonth = entries.filter(
    (e) => !e.planned && e.deletedAt === null && isInMonth(e.date, month),
  )
  const categoryName = new Map(categories.map((c) => [c.id, c.name]))
  const alerts: MonthAlert[] = []

  const ruleMade = new Map(rules.map((r) => [r.id, Date.parse(r.createdAt)]))
  for (const e of thisMonth) {
    if (e.date > today || e.recurringRuleId === null || e.occurrenceDate === null) continue
    const made = ruleMade.get(e.recurringRuleId)
    const saved = Date.parse(e.createdAt)
    if (made === undefined || saved < made || saved < kstStartOfDay(e.occurrenceDate)) continue
    const label = e.memo || (categoryName.get(e.categoryId) ?? '카테고리 없음')
    alerts.push({
      key: `recorded:${e.id}`,
      kind: 'recorded',
      at: e.createdAt,
      message: `${label} ${formatWon(e.amount)}이 자동으로 기록됐어요`,
      categoryId: e.categoryId,
    })
  }

  // 한도·계획은 기록된 지출을 저장 시각 순으로 더한다(같은 시각이면 받은 순서)
  const expenses = thisMonth
    .filter((e) => e.type === 'expense')
    .sort((a, b) => Date.parse(a.createdAt) - Date.parse(b.createdAt))

  const limited = categories
    .filter(
      (c): c is Category & { monthlyLimit: number } =>
        c.type === 'expense' && c.monthlyLimit !== null,
    )
    .sort((a, b) => a.sortOrder - b.sortOrder)
  for (const c of limited) {
    const spent = expenses.filter((e) => e.categoryId === c.id && !e.excludeFromTotal)
    alerts.push(...reachedAlerts(`limit:${c.id}`, `${c.name} 한도`, '를', c.monthlyLimit, spent))
  }

  const excludedIds = excludedCategoryIds(categories)
  const fixedRuleIds = fixedCostRuleIds(rules)
  for (const { line, amount } of allocation?.lines ?? []) {
    // 고정·저축·투자 줄은 알림을 내지 않는다
    if (!isOwnerLine(line) || amount <= 0) continue
    const spent = expenses.filter((e) => lineForEntry(e, excludedIds, fixedRuleIds) === line)
    alerts.push(...reachedAlerts(`plan:${line}`, `${ownerLabel(line, people)} 예산`, '을', amount, spent))
  }

  return alerts
    .sort(
      (a, b) =>
        Date.parse(b.at) - Date.parse(a.at) || SAME_TIME_ORDER[a.kind] - SAME_TIME_ORDER[b.kind],
    )
    .slice(0, MONTH_ALERTS_MAX)
}

/**
 * 한도·계획 하나의 80%·100% 알림. 저장 시각 순 지출을 더해 가며 처음 80%, 처음 100%(딱 맞음 포함)에 닿은 내역의 시각.
 * 80% 아래에서 한 내역으로 100%에 닿았으면 80% 알림은 내지 않는다.
 * subject는 '식비 한도'·'공용 계획', object는 그 뒤 목적격 조사(를·을)
 */
function reachedAlerts(
  key: string,
  subject: string,
  object: '를' | '을',
  limit: number,
  expenses: readonly Entry[],
): MonthAlert[] {
  const alerts: MonthAlert[] = []
  let spent = 0
  let near = false
  for (const e of expenses) {
    spent += e.amount
    const status = limitStatus(limit, spent)
    const amounts = `${formatWon(status.spent)}/${formatWon(status.limit)}`
    // 남은 금액이 0이면 한도·계획에 닿았다(넘은 경우 포함)
    if (status.left === 0) {
      alerts.push({
        key: `${key}:full`,
        kind: 'full',
        at: e.createdAt,
        message: `${subject}${object} ${status.exceeded ? '넘었어요' : '다 썼어요'} · ${amounts}`,
        categoryId: null,
      })
      break
    }
    if (!near && status.nearLimit) {
      near = true
      alerts.push({
        key: `${key}:near`,
        kind: 'near',
        at: e.createdAt,
        message: `${subject}의 80%를 썼어요 · ${amounts}`,
        categoryId: null,
      })
    }
  }
  return alerts
}
