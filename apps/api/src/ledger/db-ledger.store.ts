import { randomUUID } from 'node:crypto'
import {
  BASE_LINES,
  DEFAULT_PEOPLE,
  excludedCategoryIds,
  freshLedgerState,
  readAllocationLines,
  type Allocation,
  type Category,
  type LedgerState,
  type LedgerStore,
  type Person,
  type RecurringRule,
  type RuleValues,
  type Transaction,
} from '@gagyeboo/shared/ledger'
import {
  allocations,
  categories,
  people,
  recurringRuleValues,
  recurringRules,
  transactions,
} from '@gagyeboo/shared/schema'
import { asc, getTableColumns, inArray, sql, type SQL } from 'drizzle-orm'
import type { IndexColumn, PgColumn, PgTable, PgUpdateSetSource } from 'drizzle-orm/pg-core'
import type { Database } from '../db/db.module.js'

/** LedgerService.run이 연 DB 트랜잭션 */
export type LedgerTx = Parameters<Parameters<Database['transaction']>[0]>[0]

/** 한 문장에 넣는 줄 수. pg 문장 하나의 인자 수 한도(65535) 안에 들게 나눈다 */
const CHUNK = 1000

const iso = (value: Date) => value.toISOString()
const at = (value: string) => new Date(value)

// 장부 모양 → DB 줄. 키 순서를 여기서 정해 두어, 같은 내용이면 JSON이 같다(달라진 줄 찾기에 쓴다)

const categoryRow = (c: Category): typeof categories.$inferInsert => ({
  id: c.id,
  type: c.type,
  name: c.name,
  sortOrder: c.sortOrder,
  excludeFromTotal: c.excludeFromTotal,
  icon: c.icon,
  color: c.color,
  monthlyLimit: c.monthlyLimit,
})

const personRow = (p: Person): typeof people.$inferInsert => ({
  id: p.id,
  name: p.name,
  sortOrder: p.sortOrder,
  hiddenMonth: p.hiddenMonth,
})

const ruleRow = (r: RecurringRule): typeof recurringRules.$inferInsert => ({
  id: r.id,
  frequency: r.frequency,
  anchorDate: r.anchorDate,
  endMonth: r.endMonth,
  monthEnd: r.monthEnd,
  fixedCost: r.fixedCost,
  skippedDates: r.skippedDates,
  createdAt: at(r.createdAt),
  updatedAt: at(r.updatedAt),
})

const valueRow = (ruleId: string, v: RuleValues): typeof recurringRuleValues.$inferInsert => ({
  ruleId,
  from: v.from,
  type: v.type,
  amount: v.amount,
  categoryId: v.categoryId,
  paymentMethod: v.paymentMethod,
  memo: v.memo,
  owner: v.owner,
  excludeFromTotal: v.excludeFromTotal,
})

const transactionRow = (t: Transaction): typeof transactions.$inferInsert => ({
  id: t.id,
  type: t.type,
  amount: t.amount,
  date: t.date,
  categoryId: t.categoryId,
  paymentMethod: t.paymentMethod,
  memo: t.memo,
  merchant: t.merchant,
  owner: t.owner,
  excludeFromTotal: t.excludeFromTotal,
  recurringRuleId: t.recurringRuleId,
  occurrenceDate: t.occurrenceDate,
  createdAt: at(t.createdAt),
  updatedAt: at(t.updatedAt),
  deletedAt: t.deletedAt === null ? null : at(t.deletedAt),
})

const allocationRow = (a: Allocation): typeof allocations.$inferInsert => ({
  fromMonth: a.from,
  groups: a.lines.map((l) => ({
    line: l.line,
    amount: l.amount,
    // 고정·저축·투자 줄은 하루 금액 보기가 없어 칸 없이 둔다(JSON에서 undefined는 빠진다)
    daily: l.daily,
  })),
})

/** 반복 이력 줄의 키. 반복 항목 id(uuid)에는 '|'가 없다 */
const valueKey = (ruleId: string, from: string) => `${ruleId}|${from}`

const keyed = <S, R>(items: S[], key: (item: S) => string, row: (item: S) => R) =>
  new Map(items.map((item) => [key(item), row(item)]))

/** 장부 전체를 표마다 키 → 줄로 펼친다 */
function rowsOf(state: LedgerState) {
  const values = state.recurringRules.flatMap((r) => r.values.map((v) => ({ ruleId: r.id, v })))
  return {
    categories: keyed(state.categories, (c) => c.id, categoryRow),
    people: keyed(state.people, (p) => p.id, personRow),
    recurringRules: keyed(state.recurringRules, (r) => r.id, ruleRow),
    recurringRuleValues: keyed(
      values,
      ({ ruleId, v }) => valueKey(ruleId, v.from),
      ({ ruleId, v }) => valueRow(ruleId, v),
    ),
    transactions: keyed(state.transactions, (t) => t.id, transactionRow),
    allocations: keyed(state.allocations, (a) => a.from, allocationRow),
  }
}

type TableRows = ReturnType<typeof rowsOf>
/** 표마다 키 → 줄 JSON. 마지막으로 읽거나 쓴 DB 내용을 기억해 두는 사본이다 */
type Snapshot = { [K in keyof TableRows]: Map<string, string> }

function snapshotOf(rows: TableRows): Snapshot {
  const json = <T>(m: Map<string, T>) => new Map([...m].map(([k, r]) => [k, JSON.stringify(r)]))
  return {
    categories: json(rows.categories),
    people: json(rows.people),
    recurringRules: json(rows.recurringRules),
    recurringRuleValues: json(rows.recurringRuleValues),
    transactions: json(rows.transactions),
    allocations: json(rows.allocations),
  }
}

const emptySnapshot = (): Snapshot => ({
  categories: new Map(),
  people: new Map(),
  recurringRules: new Map(),
  recurringRuleValues: new Map(),
  transactions: new Map(),
  allocations: new Map(),
})

/** 넣거나 고칠 줄(새로 생겼거나 내용이 달라진 줄)과 지울 키 */
function diff<T>(rows: Map<string, T>, after: Map<string, string>, before: Map<string, string>) {
  const upserts: T[] = []
  for (const [key, row] of rows) if (before.get(key) !== after.get(key)) upserts.push(row)
  const removed = [...before.keys()].filter((key) => !rows.has(key))
  return { upserts, removed }
}

function chunks<T>(items: T[]): T[][] {
  const out: T[][] = []
  for (let i = 0; i < items.length; i += CHUNK) out.push(items.slice(i, i + CHUNK))
  return out
}

/** 줄을 넣고, 키가 이미 있으면 줄에 담긴 열만 새 값으로 고친다 */
async function upsert<T extends PgTable>(
  tx: LedgerTx,
  table: T,
  target: IndexColumn[],
  rows: T['$inferInsert'][],
) {
  if (rows.length === 0) return
  const columns = getTableColumns(table) as Record<string, PgColumn>
  const keys = new Set(target.map((c) => c.name))
  // 줄에 없는 열(분류의 created_at 등)은 건드리지 않는다
  const set = Object.fromEntries(
    Object.keys(rows[0])
      .filter((k) => !keys.has(columns[k].name))
      .map((k) => [k, sql.raw(`excluded."${columns[k].name}"`)]),
  ) as PgUpdateSetSource<T>
  for (const chunk of chunks(rows)) {
    await tx.insert(table).values(chunk).onConflictDoUpdate({ target, set })
  }
}

/**
 * 키 목록으로 줄을 지운다(나눠서). 조건은 늘 SQL이어야 한다:
 * Drizzle은 where(undefined)를 '조건 없음'으로 보아 표 전체를 지운다
 */
async function removeWhere(
  tx: LedgerTx,
  table: PgTable,
  keys: string[],
  where: (keys: string[]) => SQL,
) {
  if (keys.length === 0) return
  for (const chunk of chunks(keys)) await tx.delete(table).where(where(chunk))
}

/** 반복 이력 줄 키(반복 항목 id, from) 목록에 드는 줄 */
function valueKeysIn(keys: string[]): SQL {
  const pairs = keys.map((key) => {
    const [ruleId, from] = key.split('|')
    return sql`(${ruleId}::uuid, ${from}::date)`
  })
  return sql`(${recurringRuleValues.ruleId}, ${recurringRuleValues.from}) in (${sql.join(pairs, sql`, `)})`
}

/** 분류 id 목록 중 어느 내역·반복 이력도 쓰지 않는 분류 */
function unusedCategoriesIn(ids: string[]): SQL {
  return sql`${inArray(categories.id, ids)}
    and not exists (select 1 from ${transactions} where ${transactions.categoryId} = ${categories.id})
    and not exists (select 1 from ${recurringRuleValues} where ${recurringRuleValues.categoryId} = ${categories.id})`
}

/**
 * DB 장부 저장소. LedgerService.run이 연 트랜잭션(잠금을 잡은 상태) 안에서만 쓴다.
 * load는 모든 표를 장부 모양으로 읽고, save는 마지막으로 읽거나 쓴 내용과 비교해 달라진 줄만 넣기·고치기·지우기 한다.
 * 장부 함수 한 번을 다른 요청과 겹치지 않게 하는 것은 여기가 아니라 LedgerService.run의 트랜잭션과 잠금이다.
 */
export class DbLedgerStore implements LedgerStore {
  private snapshot: Snapshot | null = null

  constructor(private readonly tx: LedgerTx) {}

  async load(): Promise<LedgerState> {
    const tx = this.tx
    let categoryRows: Category[] = await tx
      .select({
        id: categories.id,
        type: categories.type,
        name: categories.name,
        sortOrder: categories.sortOrder,
        excludeFromTotal: categories.excludeFromTotal,
        icon: categories.icon,
        color: categories.color,
        monthlyLimit: categories.monthlyLimit,
      })
      .from(categories)
      .orderBy(
        sql`${categories.type} = 'income'`,
        asc(categories.sortOrder),
        asc(categories.createdAt),
      )
    if (categoryRows.length === 0) {
      // 처음(빈 DB): 기본 분류를 바로 넣는다. 읽기만 하는 작업(분류 목록)에서도 한 벌이 남게 하려는 것이다.
      // 잠금 안이라 두 기기가 동시에 처음 열어도 한 벌만 들어간다
      categoryRows = freshLedgerState(() => randomUUID()).categories
      await tx.insert(categories).values(categoryRows)
    }
    let peopleRows: Person[] = await tx
      .select({ id: people.id, name: people.name, sortOrder: people.sortOrder, hiddenMonth: people.hiddenMonth })
      .from(people)
      .orderBy(asc(people.sortOrder), asc(people.createdAt))
    if (peopleRows.length === 0) {
      // 처음(빈 DB): 기본 사람을 넣는다. 마지막 한 명은 지울 수 없으므로 비는 것은 처음뿐이다
      peopleRows = DEFAULT_PEOPLE.map((p) => ({ ...p }))
      await tx.insert(people).values(peopleRows)
    }
    // 트랜잭션은 연결 하나라 차례로 읽는다
    const txRows = await tx
      .select()
      .from(transactions)
      .orderBy(asc(transactions.createdAt), asc(transactions.id))
    const ruleRows = await tx
      .select()
      .from(recurringRules)
      .orderBy(asc(recurringRules.createdAt), asc(recurringRules.id))
    const valueRows = await tx
      .select()
      .from(recurringRuleValues)
      .orderBy(asc(recurringRuleValues.ruleId), asc(recurringRuleValues.from))
    const allocationRows = await tx.select().from(allocations).orderBy(asc(allocations.fromMonth))

    const valuesByRule = new Map<string, RuleValues[]>()
    for (const v of valueRows) {
      const list = valuesByRule.get(v.ruleId) ?? []
      list.push({
        from: v.from,
        type: v.type,
        amount: v.amount,
        categoryId: v.categoryId,
        paymentMethod: v.paymentMethod,
        memo: v.memo,
        owner: v.owner,
        excludeFromTotal: v.excludeFromTotal,
      })
      valuesByRule.set(v.ruleId, list)
    }

    const state: LedgerState = {
      version: 1,
      categories: categoryRows,
      people: peopleRows,
      transactions: txRows.map((t) => ({
        id: t.id,
        type: t.type,
        amount: t.amount,
        date: t.date,
        categoryId: t.categoryId,
        paymentMethod: t.paymentMethod,
        memo: t.memo,
        merchant: t.merchant,
        owner: t.owner,
        excludeFromTotal: t.excludeFromTotal,
        recurringRuleId: t.recurringRuleId,
        occurrenceDate: t.occurrenceDate,
        createdAt: iso(t.createdAt),
        updatedAt: iso(t.updatedAt),
        deletedAt: t.deletedAt === null ? null : iso(t.deletedAt),
      })),
      recurringRules: ruleRows.map((r) => ({
        id: r.id,
        frequency: r.frequency,
        anchorDate: r.anchorDate,
        endMonth: r.endMonth,
        monthEnd: r.monthEnd,
        fixedCost: r.fixedCost,
        values: valuesByRule.get(r.id) ?? [],
        skippedDates: r.skippedDates,
        createdAt: iso(r.createdAt),
        updatedAt: iso(r.updatedAt),
      })),
      // 예전 모양(분류를 묶던 항목, 고정 줄 전의 네 줄)으로 남은 분배는 이 장부의 합계 제외 분류로 줄 모양으로 바꿔 읽는다
      allocations: allocationRows.map((a) => ({
        from: a.fromMonth,
        lines: readAllocationLines(a.groups, excludedCategoryIds(categoryRows)),
      })),
    }
    this.snapshot = snapshotOf(rowsOf(state))
    // 사본은 DB에 있는 그대로여야 한다. 예전 모양은 읽은 그대로를 사본에 두어,
    // 다음 저장 때 줄 모양으로 바뀌게 한다
    for (const a of allocationRows) {
      const keys = a.groups.map((g) => ('line' in g ? g.line : null))
      if (keys.includes(null) || BASE_LINES.some((line) => !keys.includes(line))) {
        this.snapshot.allocations.set(a.fromMonth, JSON.stringify(a))
      }
    }
    return state
  }

  async save(state: LedgerState): Promise<void> {
    const tx = this.tx
    const rows = rowsOf(state)
    const next = snapshotOf(rows)
    // load 없이 save만 부르면(코어는 그러지 않는다) 모든 줄을 새 줄로 본다
    const before = this.snapshot ?? emptySnapshot()

    const c = diff(rows.categories, next.categories, before.categories)
    const p = diff(rows.people, next.people, before.people)
    const r = diff(rows.recurringRules, next.recurringRules, before.recurringRules)
    const v = diff(rows.recurringRuleValues, next.recurringRuleValues, before.recurringRuleValues)
    const t = diff(rows.transactions, next.transactions, before.transactions)
    const a = diff(rows.allocations, next.allocations, before.allocations)

    // 내역은 아무 표도 참조하지 않으므로 먼저 지운다. 한 번의 저장에서 회차 줄을 지우고
    // 같은 회차의 새 줄을 넣어도(반복 항목 id, 회차 날짜) 유니크 제약에 걸리지 않게 하려는 것이다
    await removeWhere(tx, transactions, t.removed, (ids) => inArray(transactions.id, ids))
    // 지울 분류 중 아무 줄도 쓰지 않는 것은 새 분류를 넣기 전에 지운다. 분류를 통째로 바꿀 때(옛 기록 가져오기)
    // 같은 이름의 새 분류가 이름 유니크 제약에 걸리지 않게 하려는 것이다.
    // 아직 쓰이는 분류(분류 삭제: 쓰던 줄을 이번 저장에서 옮김)는 아래에서 줄을 옮긴 뒤 지운다
    await removeWhere(tx, categories, c.removed, unusedCategoriesIn)

    // 넣기·고치기는 참조되는 표부터: 분류 → 반복 항목 → 이력 → 내역 → 분배
    await upsert(tx, categories, [categories.id], c.upserts)
    await upsert(tx, people, [people.id], p.upserts)
    await upsert(tx, recurringRules, [recurringRules.id], r.upserts)
    await upsert(
      tx,
      recurringRuleValues,
      [recurringRuleValues.ruleId, recurringRuleValues.from],
      v.upserts,
    )
    await upsert(tx, transactions, [transactions.id], t.upserts)
    await upsert(tx, allocations, [allocations.fromMonth], a.upserts)

    // 나머지 지우기는 거꾸로: 이력 → 반복 항목 → 분류. 분류를 지울 때는 쓰던 줄이 이미 옮겨져 있다
    await removeWhere(tx, recurringRuleValues, v.removed, valueKeysIn)
    await removeWhere(tx, recurringRules, r.removed, (ids) => inArray(recurringRules.id, ids))
    await removeWhere(tx, categories, c.removed, (ids) => inArray(categories.id, ids))
    await removeWhere(tx, people, p.removed, (ids) => inArray(people.id, ids))
    await removeWhere(tx, allocations, a.removed, (months) => inArray(allocations.fromMonth, months))

    this.snapshot = next
  }
}
