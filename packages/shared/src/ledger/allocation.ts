import { daysInMonth, monthOf, type IsoDate, type YearMonth } from './date.js'
import {
  BASE_LINES,
  DEFAULT_OWNER,
  allocationLineKeys,
  isOwnerLine,
  isFixedCost,
  type AllocationLineKey,
} from './owner.js'
import type {
  Allocation,
  AllocationLine,
  Category,
  LegacyAllocationGroup,
  MonthEntry,
  Person,
  Transaction,
} from './types.js'

// 분배(docs/superpowers/specs/2026-12-12-allocation-by-owner-design.md, 2026-12-12-allocation-fixed-line-design.md):
// 한 달 분배는 공용·사람마다 한 줄·고정·저축·투자 줄.
// 지출을 줄에 넣는 규칙(lineForEntry)을 분배 칸·하루에 써도 되는 금액·계획 80%·100% 알림이 같이 쓴다

/** 예전 분배 항목에 하루 금액 보기 값이 없을 때 켜진 것으로 보던 항목 이름 */
const LEGACY_DAILY_GROUP = '생활비'

export interface AllocationRow {
  line: AllocationLine
  /** 그 달 기록된 지출 중 이 줄에 들어가는 것(lineForEntry)의 합 */
  actual: number
  /** 날짜가 오기 전의 예정 지출(반복 회차·직접 적은 것)의 합. 실제에는 넣지 않는다 */
  planned: number
}

export interface AllocationSummary {
  /** 기록된 수입 + 예정 수입 */
  income: number
  /** 계획 합계 */
  allocated: number
  /** 수입 − 계획 합계. 음수면 계획이 수입보다 많다 */
  unallocated: number
  /** 분배의 줄. 예산 줄이 없는 사람(뺀 사람)의 지출이 있으면 그 사람 줄을 0원으로 더한다 */
  rows: AllocationRow[]
}

/** 지출 합계에서 빼는(합계 제외) 분류 id. lineForEntry·summarizeAllocation·readAllocationLines에 넘긴다 */
export function excludedCategoryIds(
  categories: Iterable<Pick<Category, 'id' | 'excludeFromTotal'>>,
): ReadonlySet<string> {
  const ids = new Set<string>()
  for (const c of categories) if (c.excludeFromTotal) ids.add(c.id)
  return ids
}

/**
 * 지출 하나가 들어갈 분배 줄. 분배 칸(실제·예정), 하루에 써도 되는 금액, 분배 계획 80%·100% 알림이 모두 이 규칙을 쓴다.
 * 위에서부터 처음 맞는 줄로 간다. 지출 1건 합계 제외 말고는 어느 줄에도 들지 않는 지출은 없다.
 * 0. 지출 1건 합계 제외(entry.excludeFromTotal) → 어느 줄에도 넣지 않는다(null). 분배 칸·하루 금액·계획 알림에서 빠진다
 * 1. 합계 제외 분류(저축·투자 등, excludedIds)의 지출 → 저축·투자 줄(누구 몫·반복과 상관없이)
 * 2. 공용 몫이고 고정비로 표시한 반복 항목(fixedRuleIds)의 회차 → 고정 줄(isFixedCost, 통계의 고정 지출과 같은 기준).
 *    표시하지 않은 반복과 반복 항목이 지워져 연결만 남은 내역은 일반 내역으로 본다. 개인 몫 반복은 그 사람 줄에 남는다
 * 3. 그 밖의 지출 → 그 지출의 누구 몫 줄(공용·사람. 몫이 없는 내역은 공용)
 */
export function lineForEntry(
  entry: Pick<Transaction, 'categoryId' | 'owner' | 'recurringRuleId' | 'excludeFromTotal'>,
  excludedIds: ReadonlySet<string>,
  fixedRuleIds: ReadonlySet<string>,
): AllocationLineKey | null {
  if (entry.excludeFromTotal === true) return null
  if (excludedIds.has(entry.categoryId)) return 'saving'
  if (isFixedCost(entry, fixedRuleIds)) return 'fixed'
  return entry.owner ?? DEFAULT_OWNER
}

/**
 * 그 달 내역(예정 포함)을 분배 줄별로 나눈다. 지출을 어느 줄에 넣을지는 lineForEntry.
 * 수입은 '수입(예정 포함)'에만 더한다. excludedIds는 합계 제외 분류 id(excludedCategoryIds),
 * fixedRuleIds는 고정비로 표시한 반복 항목 id(fixedCostRuleIds. 공용 몫 회차를 고정 줄로 센다)
 */
export function summarizeAllocation(
  allocation: Allocation,
  entries: readonly MonthEntry[],
  excludedIds: ReadonlySet<string>,
  fixedRuleIds: ReadonlySet<string>,
): AllocationSummary {
  const rows: AllocationRow[] = allocation.lines.map((line) => ({ line, actual: 0, planned: 0 }))
  const rowByLine = new Map(rows.map((row) => [row.line.line, row]))

  let income = 0
  for (const entry of entries) {
    if (entry.type === 'income') {
      income += entry.amount
      continue
    }
    const line = lineForEntry(entry, excludedIds, fixedRuleIds)
    if (line === null) continue
    let row = rowByLine.get(line)
    if (!row) {
      row = { line: { line, amount: 0 }, actual: 0, planned: 0 }
      rowByLine.set(line, row)
      // 사람 줄은 고정 줄 앞에 둔다
      const fixed = rows.findIndex((r) => r.line.line === 'fixed')
      rows.splice(isOwnerLine(line) && fixed >= 0 ? fixed : rows.length, 0, row)
    }
    if (entry.planned) row.planned += entry.amount
    else row.actual += entry.amount
  }

  const allocated = allocation.lines.reduce((sum, l) => sum + l.amount, 0)
  return { income, allocated, unallocated: income - allocated, rows }
}

/** 예전 항목이 들어갈 줄: 사람 몫이면 그 사람 줄, 묶은 분류가 있고 모두 합계 제외 분류면 저축·투자, 나머지는 공용 */
function legacyLineOf(group: LegacyAllocationGroup, excludedIds: ReadonlySet<string>): AllocationLineKey {
  if (group.owner !== undefined) return group.owner
  if (group.categoryIds.length > 0 && group.categoryIds.every((id) => excludedIds.has(id))) {
    return 'saving'
  }
  return 'shared'
}

/**
 * 저장된 분배 한 벌을 줄 모양(공용, 저장된 사람 줄, 고정, 저축·투자)으로 읽는다. 공용·고정·저축·투자 줄이 없으면 0원으로 채운다
 * (고정 줄 전에 저장된 분배는 고정 줄이 0원). 예전 모양(분류를 묶던 항목, LegacyAllocationGroup)은
 * 줄 모양으로 바꾼다. 그 달에 있어야 할 사람 줄은 linesInMonth가 맞춘다. 이미 저장된 분배(DB), 옛 기록 가져오기, 옛 브라우저 장부가 모두 이 함수로 읽는다.
 * excludedIds는 그 장부의 합계 제외 분류 id(excludedCategoryIds).
 * - 예전 항목은 legacyLineOf의 줄로 가고(고정 줄로는 가지 않는다), 같은 줄에 든 항목의 금액은 더한다
 * - 하루 금액 보기는 그 줄의 항목 중 하나라도 켜져 있으면 켠다(값이 없는 예전 항목은 이름이 생활비일 때 켜진 것)
 * - 고정·저축·투자 줄에는 하루 금액 보기가 없다
 */
export function readAllocationLines(
  stored: readonly (AllocationLine | LegacyAllocationGroup)[],
  excludedIds: ReadonlySet<string>,
): AllocationLine[] {
  const amounts = new Map<AllocationLineKey, number>()
  const daily = new Set<AllocationLineKey>()
  for (const item of stored) {
    const isLine = 'line' in item
    const key = isLine ? item.line : legacyLineOf(item, excludedIds)
    amounts.set(key, (amounts.get(key) ?? 0) + item.amount)
    const shows = isLine ? item.daily === true : (item.daily ?? item.name === LEGACY_DAILY_GROUP)
    if (shows) daily.add(key)
  }
  const [shared, ...rest] = BASE_LINES
  const isBase = (line: AllocationLineKey) => (BASE_LINES as readonly string[]).includes(line)
  return [shared, ...[...amounts.keys()].filter((line) => !isBase(line)), ...rest].map((line) => {
    const amount = amounts.get(line) ?? 0
    return isOwnerLine(line) ? { line, amount, daily: daily.has(line) } : { line, amount }
  })
}

/** 저장된 줄을 그 달의 줄(allocationLineKeys)로 맞춘다: 새로 더한 사람은 0원, 그 달에 없는 사람의 줄은 뺀다 */
export function linesInMonth(
  lines: readonly AllocationLine[],
  people: readonly Person[],
  month: YearMonth,
): AllocationLine[] {
  const byLine = new Map(lines.map((l) => [l.line, l]))
  return allocationLineKeys(people, month).map(
    (line) => byLine.get(line) ?? (isOwnerLine(line) ? { line, amount: 0, daily: false } : { line, amount: 0 }),
  )
}

/**
 * 하루에 써도 되는 금액(원): (계획 − 기록된 지출 − 이번 달 남은 예정 지출) ÷ 오늘부터 말일까지 남은 날 수(오늘 포함).
 * 원 단위로 내린다. 하루 금액 보기를 켠 줄(공용·사람)만, 이번 달(오늘이 든 달)만 보인다. 고정·저축·투자 줄에는 없다.
 * 아니거나 0 이하면 null(보이지 않는다. 이미 '넘음'·'다 씀'이 보인다).
 * 예정 지출은 날짜가 오기 전의 내역(반복 회차·직접 적은 것)이라, 곧 나갈 돈이 남은 돈처럼 보이지 않게 미리 뺀다
 */
export function dailyAllowance(
  row: Pick<AllocationRow, 'line' | 'actual' | 'planned'>,
  month: YearMonth,
  today: IsoDate,
): number | null {
  if (row.line.daily !== true || monthOf(today) !== month) return null
  const left = row.line.amount - row.actual - row.planned
  if (left <= 0) return null
  const [y, m, d] = today.split('-').map(Number)
  const perDay = Math.floor(left / (daysInMonth(y, m) - d + 1))
  return perDay > 0 ? perDay : null
}
