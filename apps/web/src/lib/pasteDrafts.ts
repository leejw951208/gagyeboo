import {
  formatWon,
  type CancelOriginal,
  type DraftLookup,
  type DraftQuery,
  type DraftsApply,
  type Category,
  type IsoDate,
  type Owner,
  type Transaction,
  type TransactionInput,
  type TransactionType,
} from '@gagyeboo/shared/ledger'
import { entryExclude, entryInputError } from './entryInput'
import type { ParsedMessage } from './smsParse'

// 문자 붙여넣기 시트의 초안 카드(한 문자 = 한 카드). 해석 결과(smsParse)와 서버의 맞춰 보기 결과를 합쳐 만들고,
// 체크한 카드를 한 번에 저장할 본문으로 바꾼다. 원문은 인식하지 못한 카드만 화면에 보이려고 들고 있다(서버로 보내지 않는다)

/** 새 내역을 만드는 카드. 화면에서 고칠 수 있다 */
export interface CreateCard {
  kind: 'create'
  key: string
  /** 저장할지 */
  checked: boolean
  /** 같은 날 같은 금액·가맹점 내역이 이미 있는지(있으면 체크를 꺼 둔다) */
  duplicate: boolean
  type: TransactionType
  amount: number | null
  date: IsoDate
  merchant: string
  categoryId: string | null
  paymentMethod: string
  memo: string
  /** 누구 몫. 이 기기에서 마지막으로 고른 몫으로 시작한다 */
  owner: Owner
  /** 이 지출만 합계 제외로 체크했는지. 처음은 꺼짐 */
  excludeFromTotal: boolean
  /** 저장하려 할 때 빠진 것 */
  error: string | null
}

/** 취소 문자 카드. 새 내역을 만들지 않고 원래 내역을 휴지통으로 보내거나 줄인다 */
export interface CancelCard {
  kind: 'cancel'
  key: string
  /** 제안(휴지통·줄이기)을 따를지. 원래 내역을 못 찾았으면 늘 false */
  checked: boolean
  amount: number
  date: IsoDate
  merchant: string | null
  original: CancelOriginal | null
}

/** 인식하지 못한 문자 카드. 원문을 보여 주고 찾은 값만 채워 직접 입력으로 넘긴다 */
export interface UnrecognizedCard {
  kind: 'unrecognized'
  key: string
  /** 문자 원문. 이 기기 화면에만 보인다 */
  raw: string
  type: TransactionType
  date: IsoDate
  merchant: string | null
  paymentMethod: string | null
}

export type DraftCard = CreateCard | CancelCard | UnrecognizedCard

/** 서버에 맞춰 볼 것: 인식한 문자의 해석 결과만(원문·결제수단은 보내지 않는다) */
export function draftQueries(messages: readonly ParsedMessage[]): DraftQuery[] {
  return messages.flatMap((m) =>
    m.amount === null
      ? []
      : [{ type: m.type, amount: m.amount, date: m.date, merchant: m.merchant, cancel: m.cancel }],
  )
}

/** 해석 결과와 맞춰 본 결과(인식한 문자 순서대로)로 카드를 만든다. 저장 카드의 몫은 owner로 시작한다 */
export function buildCards(
  messages: readonly ParsedMessage[],
  lookups: readonly DraftLookup[],
  owner: Owner,
): DraftCard[] {
  let next = 0
  return messages.map((m, i): DraftCard => {
    const key = `m-${i}`
    if (m.amount === null) {
      return {
        kind: 'unrecognized',
        key,
        raw: m.raw,
        type: m.type,
        date: m.date,
        merchant: m.merchant,
        paymentMethod: m.paymentMethod,
      }
    }
    const found = lookups[next++] ?? { suggestedCategoryId: null, duplicates: [], original: null }
    if (m.cancel) {
      return {
        kind: 'cancel',
        key,
        checked: found.original !== null,
        amount: m.amount,
        date: m.date,
        merchant: m.merchant,
        original: found.original,
      }
    }
    const duplicate = found.duplicates.length > 0
    return {
      kind: 'create',
      key,
      checked: !duplicate,
      duplicate,
      type: m.type,
      amount: m.amount,
      date: m.date,
      merchant: m.merchant ?? '',
      categoryId: found.suggestedCategoryId,
      paymentMethod: m.paymentMethod ?? '',
      memo: '',
      owner,
      excludeFromTotal: false,
      error: null,
    }
  })
}

const saves = (card: DraftCard) =>
  card.kind === 'create' ? card.checked : card.kind === 'cancel' && card.checked && card.original !== null

/** 저장할 건수(체크한 저장 카드 + 제안을 따를 취소 카드) */
export function savedCount(cards: readonly DraftCard[]): number {
  return cards.filter(saves).length
}

/** 체크한 저장 카드에 빠진 것(금액 → 분류 → 날짜). 카드 key → 문구 */
export function cardErrors(cards: readonly DraftCard[]): Map<string, string> {
  const errors = new Map<string, string>()
  for (const card of cards) {
    if (card.kind !== 'create' || !card.checked) continue
    const missing = entryInputError({ amount: card.amount, hasCategory: card.categoryId !== null, date: card.date })
    if (missing) errors.set(card.key, missing.message)
  }
  return errors
}

const textOrNull = (value: string) => (value.trim() === '' ? null : value.trim())

/**
 * 체크한 카드를 한 번에 저장할 본문으로. 빠진 것이 없는지는 cardErrors로 먼저 본다.
 * categories는 지출 1건 합계 제외 값을 정할 때 본다(고른 분류가 이미 합계 제외면 끈 채로, entryExclude)
 */
export function toApply(
  cards: readonly DraftCard[],
  categories: readonly Pick<Category, 'id' | 'excludeFromTotal'>[],
): DraftsApply {
  const body: DraftsApply = { create: [], trash: [], reduce: [] }
  for (const card of cards) {
    if (!saves(card)) continue
    if (card.kind === 'create') {
      const input: TransactionInput = {
        type: card.type,
        amount: card.amount!,
        date: card.date,
        categoryId: card.categoryId!,
        paymentMethod: textOrNull(card.paymentMethod),
        memo: textOrNull(card.memo),
        merchant: textOrNull(card.merchant),
        owner: card.owner,
        excludeFromTotal: entryExclude(
          card.type,
          card.excludeFromTotal,
          categories.find((c) => c.id === card.categoryId),
        ),
      }
      body.create.push(input)
    } else if (card.kind === 'cancel' && card.original) {
      const { original } = card
      if (original.action === 'trash') body.trash.push(original.transaction.id)
      else body.reduce.push({ id: original.transaction.id, newAmount: original.newAmount })
    }
  }
  return body
}

/** '12월 3일' */
export function shortDate(date: IsoDate): string {
  const [, m, d] = date.split('-').map(Number)
  return `${m}월 ${d}일`
}

/** 원래 내역 한 줄: '12월 3일 스타벅스 12,000원' */
export function originalLabel(tx: Pick<Transaction, 'date' | 'merchant' | 'amount'>): string {
  return [shortDate(tx.date), tx.merchant, formatWon(tx.amount)].filter(Boolean).join(' ')
}

/** 취소 카드의 물음 */
export function cancelQuestion(original: CancelOriginal): string {
  return original.action === 'trash'
    ? `원래 내역(${originalLabel(original.transaction)})을 휴지통으로 보낼까요?`
    : `원래 내역을 ${formatWon(original.newAmount)}으로 줄일까요?`
}
