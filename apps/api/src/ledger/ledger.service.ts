import { randomUUID } from 'node:crypto'
import { Inject, Injectable } from '@nestjs/common'
import { createLedger, type Ledger } from '@gagyeboo/shared/ledger'
import { sql } from 'drizzle-orm'
import { DB, type Database } from '../db/db.module.js'
import { CLOCK, type Clock } from './clock.js'
import { DbLedgerStore } from './db-ledger.store.js'

/** 장부 작업을 한 줄로 세우는 전역 잠금 키. 서버 하나에 장부 하나라 키도 하나다 */
const LEDGER_LOCK_KEY = 4_021_001

@Injectable()
export class LedgerService {
  constructor(
    @Inject(DB) private readonly db: Database,
    @Inject(CLOCK) private readonly clock: Clock,
  ) {}

  /**
   * 장부 작업 하나를 DB 트랜잭션 안에서 돌린다. 잠금을 먼저 잡아 두 기기의 요청이 한 줄로 서고,
   * fn이 끝나면 커밋, 오류가 나면 모두 되돌린다. 코어의 읽기만 하는 함수나 오류로 끝나는 함수도
   * 잠금 안에서 돌아, 그 사이에 다른 요청의 쓰기가 끼어들지 않는다.
   * 격리 수준은 기본(READ COMMITTED)이어야 한다: 잠금을 잡은 뒤의 읽기가 앞 요청이 커밋한 것을 본다.
   * (REPEATABLE READ면 잠금을 기다리기 전의 스냅숏으로 읽어 앞 요청의 쓰기를 놓친다)
   */
  run<T>(fn: (ledger: Ledger) => Promise<T>): Promise<T> {
    return this.db.transaction(async (tx) => {
      await tx.execute(sql`select pg_advisory_xact_lock(${LEDGER_LOCK_KEY})`)
      const ledger = createLedger(new DbLedgerStore(tx), {
        now: () => this.clock.now(),
        newId: randomUUID,
      })
      return fn(ledger)
    })
  }
}
