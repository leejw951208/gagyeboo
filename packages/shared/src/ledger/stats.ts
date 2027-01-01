import { daysInMonth, monthOf, type IsoDate, type YearMonth } from './date.js'
import { isExcluded, type CategoryMap } from './ledger.js'
import { isFixedCost } from './owner.js'
import type { MonthEntry, MonthTotals } from './types.js'

// 통계 탭(docs/superpowers/specs/2026-12-04-stats-design.md).
// 세는 지출은 월 요약과 같다: 합계 제외는 빼고, 예정(날짜가 오늘보다 뒤인 내역)도 뺀다.
// 최근 6개월은 서버가 장부 코어(monthTotals)로 세고, 고정·변동과 살림 습관은 화면이 이미 받은 그달 내역으로 센다

/** 통계 탭의 최근 몇 개월. 서버(GET /api/stats/months)가 이만큼 준다 */
export const STATS_MONTHS = 6

/** 통계가 보는 내역의 모양. 월 목록 내역(MonthEntry)이 맞는다 */
type StatEntry = Pick<
  MonthEntry,
  'type' | 'amount' | 'date' | 'categoryId' | 'excludeFromTotal' | 'recurringRuleId' | 'owner' | 'planned'
>

/** 지출 합계에 드는 기록된 지출인지(수입·합계 제외(분류·지출 1건)·예정은 아님) */
const countedExpense = (e: StatEntry, categories: CategoryMap) =>
  e.type === 'expense' && !e.planned && !isExcluded(e, categories)

/** 여러 달 지출의 평균. 지출이 0인 달도 세고, 원 단위 내림 */
export function averageExpense(months: readonly MonthTotals[]): number {
  if (months.length === 0) return 0
  return Math.floor(months.reduce((sum, m) => sum + m.expense, 0) / months.length)
}

export interface FixedVariable {
  /** 공용 몫이고 고정비로 표시한 반복 항목에서 온 기록된 지출 */
  fixed: number
  /** 그 밖의 기록된 지출. 표시하지 않은 반복·개인 몫 반복 지출과 반복 항목이 지워져 연결만 남은 내역도 여기 */
  variable: number
  /** 이 달에 남은 예정 고정 지출(고정비로 표시한 공용 몫 반복의 날짜가 오기 전 회차. 직접 적은 예정 지출은 넣지 않는다) */
  plannedFixed: number
}

/**
 * 고정·변동 지출. 고정은 공용 몫이고 고정비로 표시한 반복 항목(fixedRuleIds)에서 온 기록된 지출이고, 변동은 그 밖의 지출이다.
 * 분배의 고정 줄과 같은 기준(isFixedCost)이라, 표시하지 않은 반복, 개인 몫 반복, 반복 항목이 지워져 연결만 남은 내역은 변동이다.
 * 합계 제외 분류와 수입은 넣지 않아, 고정 + 변동은 그달 지출 합계와 같다
 */
export function fixedVariable(
  entries: readonly StatEntry[],
  fixedRuleIds: ReadonlySet<string>,
  categories: CategoryMap,
): FixedVariable {
  let fixed = 0
  let variable = 0
  let plannedFixed = 0
  for (const e of entries) {
    if (e.type !== 'expense' || isExcluded(e, categories)) continue
    // 예정(날짜가 오기 전)은 고정·변동에 넣지 않고, 고정비로 표시한 공용 몫 반복의 회차만 예정 고정 지출로 센다.
    // 직접 적은 예정 지출과 그 밖의 반복의 예정 회차는 날짜가 되면 변동으로 들어간다
    const isFixed = isFixedCost(e, fixedRuleIds)
    if (e.planned) {
      if (isFixed) plannedFixed += e.amount
    } else if (isFixed) fixed += e.amount
    else variable += e.amount
  }
  return { fixed, variable, plannedFixed }
}

export interface MonthHabits {
  /** 센 날 수: 이번 달이면 1일~오늘, 지난달이면 그달 전체 */
  days: number
  /** 센 날 중 지출이 0인 날 수 */
  noSpendDays: number
  /** 지출 ÷ 센 날 수, 원 단위 내림 */
  dailyAverage: number
  /** 지출이 가장 많은 날(같으면 이른 날). 지출이 없으면 null */
  topDay: { date: IsoDate; amount: number } | null
  /** 센 날에 기록된 수입·지출 수(합계 제외 분류 포함, 예정 제외) */
  recordCount: number
}

/**
 * 살림 습관. 이번 달이면 1일~오늘, 지난달이면 그달 전체를 센다. 앞으로의 달이면 null(아직 오지 않은 달).
 * 오늘 뒤 날짜로 적어 둔 내역과 예정은 세지 않는다
 */
export function monthHabits(
  entries: readonly StatEntry[],
  month: YearMonth,
  today: IsoDate,
  categories: CategoryMap,
): MonthHabits | null {
  const current = monthOf(today)
  if (month > current) return null
  const [y, m] = month.split('-').map(Number)
  const days = month === current ? Number(today.slice(8, 10)) : daysInMonth(y, m)
  const first = `${month}-01`
  const last = `${month}-${String(days).padStart(2, '0')}`

  const byDay = new Map<IsoDate, number>()
  let expense = 0
  let recordCount = 0
  for (const e of entries) {
    if (e.planned || e.date < first || e.date > last) continue
    recordCount += 1
    if (!countedExpense(e, categories)) continue
    expense += e.amount
    byDay.set(e.date, (byDay.get(e.date) ?? 0) + e.amount)
  }

  // 금액은 1원 이상이라 byDay에 있는 날은 모두 지출이 있는 날이다
  let topDay: MonthHabits['topDay'] = null
  for (const [date, amount] of byDay) {
    if (topDay === null || amount > topDay.amount || (amount === topDay.amount && date < topDay.date)) {
      topDay = { date, amount }
    }
  }
  return {
    days,
    noSpendDays: days - byDay.size,
    dailyAverage: Math.floor(expense / days),
    topDay,
    recordCount,
  }
}
