import type { ImportCounts, LedgerState } from '@gagyeboo/shared/ledger'
import { ApiError } from './apiLedger'
import { STORAGE_KEY, readLocalLedger, type StorageLike } from './localLedger'

// 옛 기록 옮기기: 서버에 붙기 전 이 기기 브라우저 저장소에 적어 둔 장부를 서버로 한 번 옮긴다.
// 서버는 자기 장부가 비어 있을 때만 받는다(POST /api/import, 아니면 409).
// 옮긴 뒤에도 브라우저 값은 지우지 않고 보관 키로 남긴다.

/** 옮기지 않기로 한 기기(서버에 이미 기록이 있었거나, 옮길 수 없는 기록이라 닫았음). 있으면 다시 묻지 않는다 */
export const DECLINED_KEY = `${STORAGE_KEY}:move-declined`

/** 옮긴 뒤 원래 값을 보관하는 키 */
export const movedKey = (time: number) => `${STORAGE_KEY}:moved:${time}`

export interface MoveStorage extends StorageLike {
  removeItem(key: string): void
}

export interface LocalRecords {
  /** 저장소에 있던 그대로의 값(보관용) */
  raw: string
  /** 지금 모양으로 맞춘 장부(서버로 보낸다) */
  state: LedgerState
  /** 배너에 보일 기록 수: 휴지통을 뺀 내역 수 */
  count: number
}

/**
 * 옮길 옛 기록. 저장소에 장부가 있고, 살아 있는 내역·반복·분배 중 하나라도 있고,
 * 옮기지 않기로 한 적이 없을 때만. 아니면 null(기본 분류만 있거나 휴지통 내역만 있는 장부는 묻지 않는다)
 */
export function recordsToMove(storage: StorageLike): LocalRecords | null {
  if (storage.getItem(DECLINED_KEY) !== null) return null
  const raw = storage.getItem(STORAGE_KEY)
  if (raw === null) return null
  const state = readLocalLedger(raw)
  if (!state) return null
  const count = state.transactions.filter((t) => t.deletedAt === null).length
  if (count === 0 && state.recurringRules.length === 0 && state.allocations.length === 0) return null
  return { raw, state, count }
}

/**
 * 옮기기 결과. moved면 서버가 넣은 개수, conflict면 서버에 이미 기록이 있어 옮기지 않음,
 * rejected면 서버가 옮길 수 없는 기록이라고 함(message는 서버 문구)
 */
export type MoveResult =
  | { kind: 'moved'; counts: ImportCounts }
  | { kind: 'conflict' }
  | { kind: 'rejected'; message: string }

/**
 * 다시 묻지 않게 적어 둔다. 이 기기 기록은 그대로 둔다.
 * 적어 두지 못해도(저장 공간 부족) 오류를 내지 않는다. 다음에 또 물어도 서버가 409·400으로 막는다
 */
export function declineMove(storage: MoveStorage): void {
  try {
    storage.setItem(DECLINED_KEY, '1')
  } catch {
    // 위 설명대로 그냥 둔다
  }
}

/**
 * 서버로 옮긴다. 성공하면 원래 값을 보관 키로 옮기고 원래 키를 지운 뒤 서버가 넣은 개수를 돌려준다.
 * 서버에 이미 기록이 있으면(409) 이 기기 기록은 그대로 두고 다시 묻지 않게 적어 둔 뒤 conflict.
 * 옮길 수 없는 기록이면(400) 저장소는 건드리지 않고 서버 문구와 함께 rejected(닫을 때 declineMove).
 * 다른 오류(연결 실패, 서버 오류)는 그대로 던진다(저장소는 건드리지 않는다)
 */
export async function moveLocalRecords(
  storage: MoveStorage,
  importState: (state: LedgerState) => Promise<ImportCounts>,
  records: LocalRecords,
  now: () => number = Date.now,
): Promise<MoveResult> {
  let counts: ImportCounts
  try {
    counts = await importState(records.state)
  } catch (err) {
    if (err instanceof ApiError && err.status === 409) {
      declineMove(storage)
      return { kind: 'conflict' }
    }
    if (err instanceof ApiError && err.status === 400) return { kind: 'rejected', message: err.message }
    throw err
  }
  try {
    // 복사한 뒤 지운다
    storage.setItem(movedKey(now()), records.raw)
    storage.removeItem(STORAGE_KEY)
  } catch {
    // 보관하지 못하면(저장 공간 부족) 원래 값을 그대로 두고 다시 묻지 않게만 한다. 서버로는 이미 옮겼다
    declineMove(storage)
  }
  return { kind: 'moved', counts }
}

/**
 * 옮긴 뒤 안내. 내역 수는 배너가 물은 수(휴지통을 뺀 내역)와 같게 한다.
 * 서버가 넣은 개수(ImportCounts)는 휴지통에 있던 것도 세므로 쓰지 않는다
 */
export const movedMessage = (records: Pick<LocalRecords, 'count'>) =>
  `기록을 서버로 옮겼어요. (내역 ${records.count}건)`

/** 이 브라우저의 localStorage. 막혀 있으면(사생활 보호 모드 등) null */
export function browserStorage(): MoveStorage | null {
  try {
    return window.localStorage
  } catch {
    return null
  }
}
