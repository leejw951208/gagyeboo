import { ConflictException, Inject, Injectable, NotFoundException } from '@nestjs/common'
import {
  type Category,
  type CreateCategoryInput,
  DEFAULT_CATEGORIES,
  type UpdateCategoryInput,
  categories,
} from '@gagyeboo/shared'
import { and, asc, eq, ne, sql, type SQL } from 'drizzle-orm'
import { DB, type Database } from '../db/db.module.js'

/** 기본 분류를 채울 때 잡는 잠금 키. 두 기기가 동시에 처음 열어도 한 벌만 들어가게 한다 */
const SEED_LOCK_KEY = 4_021_001

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

/** API가 돌려주는 열 */
const columns = {
  id: categories.id,
  type: categories.type,
  name: categories.name,
  sortOrder: categories.sortOrder,
  excludeFromTotal: categories.excludeFromTotal,
}

type Tx = Parameters<Parameters<Database['transaction']>[0]>[0]
type Executor = Database | Tx

/** pg 유니크 제약 위반(23505). Drizzle은 원래 오류를 cause에 담는다 */
function isUniqueViolation(error: unknown): boolean {
  const e = error as { code?: string; cause?: { code?: string } }
  return e?.code === '23505' || e?.cause?.code === '23505'
}

const duplicate = () => new ConflictException('이미 있는 분류예요.')
const notFound = () => new NotFoundException('없는 분류입니다.')

@Injectable()
export class CategoriesService {
  constructor(@Inject(DB) private readonly db: Database) {}

  /** 전체 분류. 지출이 먼저, 같은 유형은 순서대로. 비어 있으면 기본 분류를 채운다 */
  async list(): Promise<Category[]> {
    const rows = await this.selectAll(this.db)
    if (rows.length > 0) return rows
    return this.db.transaction(async (tx) => {
      await this.ensureDefaults(tx)
      return this.selectAll(tx)
    })
  }

  /** 같은 유형 맨 뒤에 추가. 수입 분류는 합계 제외를 늘 끈다 */
  async create(input: CreateCategoryInput): Promise<Category> {
    try {
      return await this.db.transaction(async (tx) => {
        await this.ensureDefaults(tx)
        await this.assertNameFree(tx, input.type, input.name)
        const [{ max }] = await tx
          .select({ max: sql<number | null>`max(${categories.sortOrder})` })
          .from(categories)
          .where(eq(categories.type, input.type))
        const [row] = await tx
          .insert(categories)
          .values({
            type: input.type,
            name: input.name,
            sortOrder: (max ?? -1) + 1,
            excludeFromTotal: input.type === 'expense' && (input.excludeFromTotal ?? false),
          })
          .returning(columns)
        return row
      })
    } catch (error) {
      // 같은 이름을 동시에 넣으면 확인은 둘 다 통과하고, 늦은 쪽이 유니크 인덱스에 걸린다
      if (isUniqueViolation(error)) throw duplicate()
      throw error
    }
  }

  /** 이름과 합계 제외를 고친다 */
  async update(id: string, input: UpdateCategoryInput): Promise<Category> {
    if (!UUID.test(id)) throw notFound()
    try {
      return await this.db.transaction(async (tx) => {
        const [current] = await tx.select(columns).from(categories).where(eq(categories.id, id))
        if (!current) throw notFound()
        const patch: Partial<typeof categories.$inferInsert> = {}
        if (input.name !== undefined) {
          await this.assertNameFree(tx, current.type, input.name, id)
          patch.name = input.name
        }
        if (input.excludeFromTotal !== undefined) {
          patch.excludeFromTotal = current.type === 'expense' && input.excludeFromTotal
        }
        const [row] = await tx
          .update(categories)
          .set(patch)
          .where(eq(categories.id, id))
          .returning(columns)
        return row
      })
    } catch (error) {
      if (isUniqueViolation(error)) throw duplicate()
      throw error
    }
  }

  private selectAll(db: Executor) {
    return db
      .select(columns)
      .from(categories)
      .orderBy(sql`${categories.type} = 'income'`, asc(categories.sortOrder), asc(categories.createdAt))
  }

  /** 분류가 하나도 없으면 기본 분류를 넣는다. 잠금을 잡고 다시 확인해 한 벌만 들어가게 한다 */
  private async ensureDefaults(tx: Tx) {
    await tx.execute(sql`select pg_advisory_xact_lock(${SEED_LOCK_KEY})`)
    if ((await tx.$count(categories)) > 0) return
    await tx.insert(categories).values(DEFAULT_CATEGORIES.map((c) => ({ ...c })))
  }

  /** 같은 유형 안에서 이름이 겹치는지(앞뒤 공백·대소문자 무시). selfId는 자기 자신을 뺀다 */
  private async assertNameFree(
    tx: Tx,
    type: Category['type'],
    name: string,
    selfId?: string,
  ) {
    const conditions: SQL[] = [
      eq(categories.type, type),
      sql`lower(btrim(${categories.name})) = lower(btrim(${name}))`,
    ]
    if (selfId) conditions.push(ne(categories.id, selfId))
    const [same] = await tx
      .select({ id: categories.id })
      .from(categories)
      .where(and(...conditions))
      .limit(1)
    if (same) throw duplicate()
  }
}
