import {
  CATEGORY_NAME_MAX,
  DEFAULT_OWNER,
  MAX_AMOUNT,
  MERCHANT_MAX,
  SHARED_OWNER,
  addAmount,
  endLabel,
  endMonthBefore,
  firstDateError,
  firstOccurrenceAfter,
  formatNumber,
  formatWon,
  isValidIsoDate,
  isVirtualEntry,
  monthLabel,
  monthOf,
  occurrencesBetween,
  parseAmountInput,
  patternOf,
  periodLabel,
  scheduleLabel,
  uuidV4,
  valuesAt,
  withRo,
  type Category,
  type Frequency,
  type IsoDate,
  type MonthEntry,
  type Owner,
  type RecurringRule,
  type TransactionInput,
  type TransactionType,
  type YearMonth,
} from '@gagyeboo/shared/ledger'
import { useEffect, useId, useMemo, useRef, useState, type FormEvent } from 'react'
import { isConnectionError } from '../data/apiLedger'
import { readLastOwner, writeLastOwner } from '../data/lastOwner'
import { browserStorage } from '../data/moveLocal'
import type { OutboxItem } from '../data/outbox'
import {
  useCreateCategory,
  useCreateRecurring,
  useDeleteFromOccurrence,
  useDeletePreview,
  useDeleteTransaction,
  useEndRule,
  useEndRuleAfter,
  useMakeRecurring,
  usePeople,
  useSaveOccurrence,
  useSaveTransaction,
  useSkipOccurrence,
  useUpdateFromOccurrence,
  useUpdateRule,
} from '../data/queries'
import { filterCategories, newCategoryNote, pickCategory } from '../lib/categoryPick'
import { entryExclude, entryInputError } from '../lib/entryInput'
import { isOutsideSeries } from '../lib/occurrence'
import { recurringDate } from '../lib/recurringDate'
import { ExcludeCheck } from './ExcludeCheck'
import { OwnerPicker } from './OwnerPicker'
import { RecurringFields, type ScheduleChoice } from './RecurringFields'

/** 인식하지 못한 문자에서 '직접 입력'으로 열 때 미리 채울 값(문자에서 찾은 것만. 원문은 넘기지 않는다) */
export interface EntryPrefill {
  type: TransactionType
  merchant: string | null
  paymentMethod: string | null
}

/**
 * 기록 화면을 무엇으로 여는지. pending은 보내기 전 내역(보낼 줄)의 '고쳐서 다시 보내기':
 * 고치면 같은 id로 다시 줄에 넣고 바로 보내 본다
 */
export type EntryTarget =
  | { kind: 'new'; recurring: boolean; date?: IsoDate; prefill?: EntryPrefill }
  | { kind: 'entry'; entry: MonthEntry }
  | { kind: 'rule'; rule: RecurringRule }
  | { kind: 'pending'; item: OutboxItem }

/** 보낼 줄(오프라인 입력). 넣지 못하면(기기 저장소를 못 씀) put이 false */
export interface EntryOutbox {
  put(id: string, input: TransactionInput): boolean
  flush(): void
}

/** 처음부터 서버에 한 번도 닿지 못한 기기: 기기에 둔 분류 목록도 없어 적을 수 없다 */
const NEEDS_SERVER = '서버에 한 번 연결된 뒤에 쓸 수 있어요.'
/** 연결 오류로 새 내역을 보낼 줄에 넣고 시트를 닫을 때 안내 */
export const QUEUED_NOTICE = '연결되면 보낼게요.'
/** 반복 등록은 보낼 줄에 넣지 않는다 */
const RECURRING_OFFLINE = '자동 기록 등록은 연결된 뒤에 할 수 있어요.'
/** 고친 보내기 전 내역을 기기 저장소에 다시 넣지 못했을 때 */
const REQUEUE_FAILED = '이 기기에 저장하지 못했어요. 다시 해 주세요.'
/** 새 분류는 서버가 만든다. 연결이 없으면 보낼 줄에 넣지 않고 알린다 */
const NEW_CATEGORY_OFFLINE = '새 카테고리는 연결된 뒤에 만들 수 있어요.'

interface Props {
  target: EntryTarget
  categories: readonly Category[]
  usage: Record<string, number>
  paymentMethods: readonly string[]
  rules: readonly RecurringRule[]
  today: IsoDate
  onClose: () => void
  /** 저장한 내역의 날짜. 그 달로 이동할 때 쓴다 */
  onSaved?: (date: IsoDate) => void
  /** '이 회차만 건너뛰기'로 휴지통에 간 내역의 id. 되돌리기 안내를 띄울 때 쓴다 */
  onSkipped?: (id: string) => void
  /** 새 기록 머리의 '문자 붙여넣기'. 주면 버튼을 보이고, 누르면 이 시트를 닫고 붙여넣기 시트로 간다 */
  onPaste?: () => void
  /**
   * 보낼 줄. 주면 새 내역(일반 지출·수입)을 연결 오류로 저장하지 못했을 때 줄에 넣고 시트를 닫는다.
   * 보내기 전 내역 고치기(pending)는 같은 id로 다시 넣고 바로 보내 본다
   */
  outbox?: EntryOutbox
  /** 새 내역을 보낼 줄에 넣고 닫았을 때('연결되면 보낼게요.' 안내) */
  onQueued?: () => void
  /** 분류 목록을 한 번도 받지 못했다(처음부터 연결 안 된 기기). 적을 수 없다고 알린다 */
  needsServer?: boolean
}

const QUICK_AMOUNTS = [
  { label: '+1천', value: 1_000 },
  { label: '+5천', value: 5_000 },
  { label: '+1만', value: 10_000 },
]

const SUGGESTED_PAYMENTS = ['현금', '체크카드', '신용카드', '계좌이체']

interface Draft {
  type: TransactionType
  amount: number | null
  categoryId: string | null
  date: IsoDate
  paymentMethod: string
  memo: string
  merchant: string
  owner: Owner
  /** 이 지출만 합계 제외로 체크했는지 */
  excludeFromTotal: boolean
}

/** lastOwner: 새 내역의 몫 처음 값(이 기기에서 마지막으로 고른 몫). 고치기는 그 내역·반복의 몫으로 시작한다 */
function initialDraft(target: EntryTarget, today: IsoDate, lastOwner: () => Owner): Draft {
  if (target.kind === 'pending') {
    const { input } = target.item
    return {
      type: input.type,
      amount: input.amount,
      categoryId: input.categoryId,
      date: input.date,
      paymentMethod: input.paymentMethod ?? '',
      memo: input.memo ?? '',
      merchant: input.merchant ?? '',
      // 몫 칸이 생기기 전에 줄에 넣은 내역은 서버가 만들 때처럼 공용
      owner: input.owner ?? DEFAULT_OWNER,
      excludeFromTotal: input.excludeFromTotal ?? false,
    }
  }
  if (target.kind === 'entry') {
    const { entry } = target
    return {
      type: entry.type,
      amount: entry.amount,
      categoryId: entry.categoryId,
      date: entry.date,
      paymentMethod: entry.paymentMethod ?? '',
      memo: entry.memo ?? '',
      merchant: entry.merchant ?? '',
      owner: entry.owner,
      excludeFromTotal: entry.excludeFromTotal,
    }
  }
  if (target.kind === 'rule') {
    // 반복 항목 고치기는 다음 회차의 내용으로 채운다. date는 화면에 보이지 않고 기준으로만 쓴다
    const { rule } = target
    const next = firstOccurrenceAfter(patternOf(rule), today) ?? rule.anchorDate
    const values = valuesAt(rule, next)
    return {
      type: values.type,
      amount: values.amount,
      categoryId: values.categoryId,
      date: next,
      paymentMethod: values.paymentMethod ?? '',
      memo: values.memo ?? '',
      merchant: '',
      owner: values.owner,
      excludeFromTotal: values.excludeFromTotal,
    }
  }
  // 달력에서 '이 날 기록'으로 열면 그 날짜로, 인식하지 못한 문자의 '직접 입력'이면 문자에서 찾은 값으로 시작한다
  const date = target.date ?? today
  const { prefill } = target
  return {
    type: prefill?.type ?? 'expense',
    amount: null,
    categoryId: null,
    date,
    paymentMethod: prefill?.paymentMethod ?? '',
    memo: '',
    merchant: prefill?.merchant ?? '',
    owner: lastOwner(),
    // 새 내역은 늘 합계에 넣는 것으로 시작한다(기억하지 않는다)
    excludeFromTotal: false,
  }
}

/** 기록 화면: 금액 → 분류 → 저장 순서로 적는다 */
export function EntrySheet({
  target,
  categories,
  usage,
  paymentMethods,
  rules,
  today,
  onClose,
  onSaved,
  onSkipped,
  onPaste,
  outbox,
  onQueued,
  needsServer = false,
}: Props) {
  const dialogRef = useRef<HTMLDialogElement>(null)
  const amountRef = useRef<HTMLInputElement>(null)
  const dateRef = useRef<HTMLInputElement>(null)
  const categoryRef = useRef<HTMLInputElement>(null)
  const ids = useId()

  const entry = target.kind === 'entry' ? target.entry : null
  const ruleTarget = target.kind === 'rule' ? target.rule : null
  const pendingItem = target.kind === 'pending' ? target.item : null
  const isNew = target.kind === 'new'
  // 새 내역의 id. 화면이 정해 보내므로, 응답을 못 받아 보낼 줄에서 다시 보내도 서버에 하나만 생긴다.
  // 시트를 연 동안 같은 id를 쓴다(저장을 다시 눌러도 하나). 보내기 전 내역은 그 id 그대로
  const [newId] = useState(() => pendingItem?.id ?? uuidV4())
  // 반복 항목에서 나온 내역(저장됐든 예정이든). 반복 항목이 목록에서 지워졌으면 일반 내역처럼 고친다
  const series =
    entry?.recurringRuleId && entry.occurrenceDate
      ? (rules.find((r) => r.id === entry.recurringRuleId) ?? null)
      : null
  const occurrence = series && entry?.occurrenceDate ? { rule: series, date: entry.occurrenceDate } : null
  // 계산한 예정 회차인데 반복 항목을 못 찾으면(아직 못 불러왔거나 다른 탭에서 지움) 고칠 수 없다
  const missingSeries = entry !== null && isVirtualEntry(entry) && series === null
  // 반복이 끝난 뒤로 남은 회차(날짜를 앞당겨 기록해 둔 내역). 그 내역만 지우고 '이후 모두'는 없다
  const outsideSeries = occurrence !== null && isOutsideSeries(occurrence.rule, occurrence.date)
  // '삭제'가 그 회차부터 이후를 모두 지우는 반복 내역. 지우려는 순간 '이 회차만 건너뛰기'도 고를 수 있다
  // (반복이 끝난 뒤로 남은 회차는 '삭제'가 이미 그 내역만 지우므로 건너뛰기를 따로 두지 않는다)
  const deletesFromHere = occurrence !== null && !outsideSeries
  // 반복이 아닌 내역(반복 항목이 지워져 연결만 남은 내역 포함). 고치면서 반복으로 바꿀 수 있다
  const plainEntry = entry !== null && occurrence === null && !missingSeries
  // '자동 기록 끄기'로 끊을 회차: 이 회차와 오늘 중 늦은 날 다음 회차. 없으면 이미 끝난 반복이라 버튼을 두지 않는다
  const stopFrom = occurrence
    ? firstOccurrenceAfter(
        patternOf(occurrence.rule),
        occurrence.date > today ? occurrence.date : today,
      )
    : null

  const people = usePeople()
  const [draft] = useState(() => initialDraft(target, today, () => readLastOwner(browserStorage(), people)))
  const [type, setType] = useState<TransactionType>(draft.type)
  const [amount, setAmount] = useState<number | null>(draft.amount)
  // 보내기 전 내역의 분류가 그 사이 지워졌으면(서버가 거절한 까닭) 다시 고르게 비운다
  const [categoryId, setCategoryId] = useState<string | null>(() =>
    pendingItem && !categories.some((c) => c.id === draft.categoryId) ? null : draft.categoryId,
  )
  // 사용자가 고른 날짜. 실제로 쓰는 날짜(date)는 매월 말일 반복일 때만 그달 말일로 바뀐다
  const [pickedDate, setPickedDate] = useState(draft.date)
  const [paymentMethod, setPaymentMethod] = useState(draft.paymentMethod)
  const [memo, setMemo] = useState(draft.memo)
  // 가맹점(문자 붙여넣기에서 저장한 것) 칸은 가맹점이 있는 내역을 고칠 때와, 찾은 가맹점으로 '직접 입력'을 열 때만 보인다
  const showsMerchant = draft.merchant !== ''
  const [merchant, setMerchant] = useState(draft.merchant)
  const [owner, setOwner] = useState<Owner>(draft.owner)
  // 지출 1건 합계 제외 체크. 저장할 값은 고른 분류와 함께 정한다(entryExclude)
  const [excludeChecked, setExcludeChecked] = useState(draft.excludeFromTotal)
  const [error, setError] = useState<string | null>(null)
  // 최대 금액을 넘게 붙여 넣으면 입력을 받지 않으므로, 왜 안 들어가는지 알려 준다
  const [amountError, setAmountError] = useState<string | null>(null)
  const [confirmingDelete, setConfirmingDelete] = useState(false)
  const [confirmingStop, setConfirmingStop] = useState(false)
  // 분류 칸에 입력한 글자. 칩을 거르고, 같은 이름이 없으면 저장할 때 그 이름으로 새로 만든다
  const [categoryText, setCategoryText] = useState('')
  // isPending은 다음 렌더까지 갱신되지 않아, 연달아 제출하면 분류를 두 번 만들 수 있다
  const creatingCategory = useRef(false)
  // 반복 등록 (새 내역, 반복이 아닌 내역 고치기)
  const [recurring, setRecurring] = useState(target.kind === 'new' && target.recurring)
  const [frequency, setFrequency] = useState<Frequency>('monthly')
  // 매월 말일: 반복이 켜져 있는 동안 날짜는 고른 날짜의 그달 말일이다
  const [monthEnd, setMonthEnd] = useState(false)
  const date = recurringDate(pickedDate, { recurring, monthEnd })
  const [endMonth, setEndMonth] = useState<YearMonth | null>(
    target.kind === 'rule' ? target.rule.endMonth : null,
  )
  // 고정비로 세기 체크. 새 자동 기록은 늘 꺼진 것으로 시작한다
  const [fixedChecked, setFixedChecked] = useState(ruleTarget?.fixedCost ?? false)

  const save = useSaveTransaction()
  const remove = useDeleteTransaction()
  const createCategory = useCreateCategory()
  const createRecurring = useCreateRecurring()
  const saveOccurrence = useSaveOccurrence()
  const updateFrom = useUpdateFromOccurrence()
  const deleteFrom = useDeleteFromOccurrence()
  const skip = useSkipOccurrence()
  const updateRule = useUpdateRule()
  const endRule = useEndRule()
  const endAfter = useEndRuleAfter()
  const makeRecurring = useMakeRecurring()
  const preview = useDeletePreview(
    occurrence?.rule.id ?? '',
    occurrence?.date ?? '',
    deletesFromHere && confirmingDelete,
  )

  useEffect(() => {
    const dialog = dialogRef.current
    if (dialog && !dialog.open) dialog.showModal()
    if (isNew) amountRef.current?.focus()
  }, [isNew])

  // 자주 쓴 분류가 앞에 온다
  const choices = useMemo(
    () =>
      categories
        .filter((c) => c.type === type)
        .sort((a, b) => (usage[b.id] ?? 0) - (usage[a.id] ?? 0) || a.sortOrder - b.sortOrder),
    [categories, type, usage],
  )

  const payments = useMemo(
    () => [...new Set([...paymentMethods, ...SUGGESTED_PAYMENTS])],
    [paymentMethods],
  )

  // 입력한 글자가 이름에 든 분류만 보인다
  const shownChoices = useMemo(() => filterCategories(choices, categoryText), [choices, categoryText])
  // 저장할 분류: 입력했으면 그 이름(있던 분류 또는 새 이름), 아니면 누른 칩
  const pick = pickCategory(choices, categoryText, categoryId)
  const pickedId = pick.kind === 'existing' ? pick.id : null
  const selectedCategory = categories.find((c) => c.id === pickedId)
  const excludeFromTotal = entryExclude(type, excludeChecked, selectedCategory)
  // 고정비는 합계에 넣는 공용 몫 지출만이라, 아니면 칸을 숨기고 끈 것으로 저장한다
  const canBeFixed =
    type === 'expense' &&
    owner === SHARED_OWNER &&
    !excludeFromTotal &&
    selectedCategory?.excludeFromTotal !== true
  const fixedCost = canBeFixed && fixedChecked

  const validDate = isValidIsoDate(date)
  // 1년보다 이전이면 저장이 막히므로 건수 대신 그 이유를 보여 준다
  const dateError = recurring && validDate ? firstDateError(date, today) : null
  // 날짜가 오늘보다 이전이면 저장하자마자 기록될 회차 수(첫 회차 포함)
  const pastCount =
    recurring && validDate && !dateError && date < today
      ? occurrencesBetween({ frequency, anchorDate: date, endMonth, monthEnd }, date, today).length
      : 0

  const close = () => dialogRef.current?.close()

  function changeType(next: TransactionType) {
    setType(next)
    if (categories.find((c) => c.id === categoryId)?.type !== next) setCategoryId(null)
  }

  /** 종료 달은 시작보다 이를 수 없고, 매년이면 기준 월에 맞춘다 */
  function fitEndMonth(end: YearMonth | null, anchor: IsoDate, freq: Frequency): YearMonth | null {
    if (end === null || !isValidIsoDate(anchor)) return end
    const fitted = freq === 'yearly' ? `${end.slice(0, 4)}-${anchor.slice(5, 7)}` : end
    return fitted < monthOf(anchor) ? null : fitted
  }

  function changeDate(next: IsoDate) {
    setPickedDate(next)
    const anchor = recurringDate(next, { recurring, monthEnd })
    setEndMonth((end) => fitEndMonth(end, anchor, frequency))
  }

  function changeSchedule(choice: ScheduleChoice) {
    const nextFrequency: Frequency = choice === 'yearly' ? 'yearly' : 'monthly'
    const nextMonthEnd = choice === 'monthEnd'
    const anchor = recurringDate(pickedDate, { recurring, monthEnd: nextMonthEnd })
    setFrequency(nextFrequency)
    setMonthEnd(nextMonthEnd)
    setEndMonth((end) => fitEndMonth(end, anchor, nextFrequency))
  }

  /** 칩을 누르면 그 분류를 고르고 입력한 글자는 지운다(입력이 남아 있으면 입력한 이름이 이긴다) */
  function chooseCategory(id: string) {
    setCategoryId(id)
    setCategoryText('')
  }

  /** 입력을 확인한다. 빠진 게 있으면 오류를 보여 주고 false */
  function checkInput(): boolean {
    const missing = entryInputError({ amount, hasCategory: pick.kind !== 'none', date })
    if (missing) {
      setError(missing.message)
      if (missing.field === 'amount') amountRef.current?.focus()
      if (missing.field === 'date') dateRef.current?.focus()
      return false
    }
    setError(null)
    return true
  }

  /**
   * 저장할 내용을 돌려준다. checkInput을 통과한 뒤에 부른다.
   * 새 이름을 입력했으면 분류를 먼저 만든다. 만들지 못하면 오류를 보여 주고 null
   */
  async function readInput(): Promise<TransactionInput | null> {
    let id = pickedId
    if (pick.kind === 'new') {
      if (creatingCategory.current) return null
      creatingCategory.current = true
      try {
        const created = await createCategory.mutateAsync({ type, name: pick.name })
        // 만든 분류를 고른 것으로 둔다. 이어지는 저장이 실패해 다시 눌러도 또 만들지 않는다
        chooseCategory(created.id)
        id = created.id
      } catch (err) {
        setError(isConnectionError(err) ? NEW_CATEGORY_OFFLINE : (err as Error).message)
        return null
      } finally {
        creatingCategory.current = false
      }
    }
    const input: TransactionInput = {
      type,
      amount: amount!,
      date,
      categoryId: id!,
      paymentMethod,
      memo,
      owner,
      excludeFromTotal,
    }
    // 가맹점 칸이 없으면 보내지 않는다(서버가 그대로 둔다). 칸을 비우면 지운다(null)
    if (showsMerchant) input.merchant = merchant.trim() === '' ? null : merchant
    return input
  }

  const done = (savedDate: IsoDate) => {
    // 새 내역(반복 등록·보낼 줄에 넣음 포함)을 저장하면 고른 몫을 이 기기의 다음 새 내역 처음 값으로 기억한다
    if (isNew) writeLastOwner(browserStorage(), owner)
    onSaved?.(savedDate)
    close()
  }
  const fail = (err: Error) => setError(err.message)

  async function submit(event: FormEvent) {
    event.preventDefault()
    if (needsServer) {
      setError(NEEDS_SERVER)
      return
    }
    if (!checkInput()) return
    const input = await readInput()
    if (!input) return
    if (pendingItem) {
      // 보내기 전 내역 고치기: 같은 id로 줄에 다시 넣고(거절 문구는 지워진다) 바로 보내 본다
      if (!outbox?.put(pendingItem.id, input)) {
        setError(REQUEUE_FAILED)
        return
      }
      outbox.flush()
      done(input.date)
      return
    }
    if (ruleTarget) {
      // 내용을 하나라도 바꿨을 때만 다음 회차부터 '이후 모두'. 종료만 바꿨으면 미리 고친 회차는 그대로 둔다
      const { date: _date, merchant: _merchant, ...content } = input
      const changed =
        type !== draft.type ||
        amount !== draft.amount ||
        input.categoryId !== draft.categoryId ||
        owner !== draft.owner ||
        excludeFromTotal !== draft.excludeFromTotal ||
        paymentMethod.trim() !== draft.paymentMethod.trim() ||
        memo.trim() !== draft.memo.trim()
      updateRule.mutate(
        { ruleId: ruleTarget.id, content: changed ? content : null, endMonth, fixedCost },
        { onSuccess: close, onError: fail },
      )
      return
    }
    if (occurrence) {
      // Enter로 제출하면 더 안전한 '이 내역만 저장'
      saveOccurrence.mutate(
        { ruleId: occurrence.rule.id, occurrenceDate: occurrence.date, input },
        { onSuccess: (saved) => done(saved.date), onError: fail },
      )
      return
    }
    if (plainEntry && recurring && entry) {
      makeRecurring.mutate(
        { id: entry.id, input: { frequency, monthEnd, endMonth, fixedCost, transaction: input } },
        { onSuccess: () => done(input.date), onError: fail },
      )
      return
    }
    if (isNew && recurring) {
      // 반복 등록은 보낼 줄에 넣지 않는다(오프라인 입력은 새 일반 내역만)
      createRecurring.mutate(
        { frequency, monthEnd, endMonth, fixedCost, transaction: input },
        {
          onSuccess: () => done(input.date),
          onError: (err) => (isConnectionError(err) ? setError(RECURRING_OFFLINE) : fail(err)),
        },
      )
      return
    }
    if (entry) {
      save.mutate(
        { kind: 'update', id: entry.id, input },
        { onSuccess: (saved) => done(saved.date), onError: fail },
      )
      return
    }
    save.mutate(
      { kind: 'create', id: newId, input },
      {
        onSuccess: (saved) => done(saved.date),
        onError: (err) => {
          // 서버에 닿지 못했으면 보낼 줄에 넣고 닫는다. 기기 저장소를 못 쓰면 지금처럼 오류 문구만
          if (isConnectionError(err) && outbox?.put(newId, input)) {
            onQueued?.()
            done(input.date)
            return
          }
          fail(err)
        },
      },
    )
  }

  /** '이후 내역도 모두 바꾸기'. 반복 날짜는 바꿀 수 없다 */
  async function saveFromHere() {
    if (!occurrence || !checkInput()) return
    if (date !== draft.date) {
      setError('자동 기록 날짜는 바꿀 수 없어요. 이 내역만 저장하거나, 이 회차부터 지우고 새로 등록하세요.')
      return
    }
    const input = await readInput()
    if (!input) return
    // 가맹점은 반복 항목 내용에 두지 않는다(이 회차의 가맹점은 '이 내역만 저장'으로 고친다)
    const { date: _date, merchant: _merchant, ...content } = input
    updateFrom.mutate(
      { ruleId: occurrence.rule.id, occurrenceDate: occurrence.date, content },
      { onSuccess: () => done(input.date), onError: fail },
    )
  }

  function deleteTx() {
    if (!entry && !ruleTarget) return
    if (!confirmingDelete) {
      setConfirmingDelete(true)
      setConfirmingStop(false)
      return
    }
    if (ruleTarget) {
      endRule.mutate(ruleTarget.id, { onSuccess: close, onError: fail })
      return
    }
    if (!entry) return
    if (occurrence && deletesFromHere) {
      deleteFrom.mutate(
        { ruleId: occurrence.rule.id, occurrenceDate: occurrence.date },
        { onSuccess: close, onError: fail },
      )
      return
    }
    remove.mutate(entry.id, { onSuccess: close, onError: fail })
  }

  /** '이 회차만 건너뛰기': 그 회차만 휴지통으로 보내고 반복은 이어 간다. 시트를 닫고 되돌리기 안내를 띄운다 */
  function skipThis() {
    if (!occurrence) return
    skip.mutate(
      { ruleId: occurrence.rule.id, occurrenceDate: occurrence.date },
      {
        onSuccess: (skipped) => {
          onSkipped?.(skipped.id)
          close()
        },
        onError: fail,
      },
    )
  }

  /** '자동 기록 끄기': 한 번 누르면 안내, 한 번 더 누르면 이 회차까지 남기고 끝낸다 */
  function stopRecurring() {
    if (!occurrence) return
    if (!confirmingStop) {
      setConfirmingStop(true)
      setConfirmingDelete(false)
      return
    }
    endAfter.mutate(
      { ruleId: occurrence.rule.id, occurrenceDate: occurrence.date },
      { onSuccess: close, onError: fail },
    )
  }

  function stopWarning(): string | null {
    if (!occurrence || !stopFrom || !confirmingStop) return null
    const end = endMonthBefore(patternOf(occurrence.rule), stopFrom)
    const until = end ? `자동 기록이 ${withRo(periodLabel(occurrence.rule.frequency, end))} 끝나요` : '자동 기록이 끝나요'
    const head =
      occurrence.date > today
        ? `이 내역까지만 남기고 ${until}.`
        : `앞으로의 자동 기록 내역이 없어지고 ${until}.`
    return `${head} 이미 기록된 내역은 그대로 남아요.`
  }

  /** 반복 회차를 지우기 전 안내. 그 회차부터 이후가 모두 지워진다 */
  function deleteWarning(): string | null {
    if (ruleTarget && confirmingDelete) {
      return '앞으로의 자동 기록 내역이 모두 삭제되고 자동 기록이 끝나요. 이미 기록된 내역은 남아요.'
    }
    if (!occurrence || !confirmingDelete || !preview.data) return null
    const { first, endMonth: cutEnd, recordedCount } = preview.data
    const head =
      first || cutEnd === null
        ? '이 자동 기록의 내역이 모두 삭제되고 자동 기록도 없어져요.'
        : `이 내역부터 이후 자동 기록 내역이 모두 삭제되고, 자동 기록은 ${withRo(periodLabel(occurrence.rule.frequency, cutEnd))} 끝나요.`
    return recordedCount > 0 ? `${head} 기록된 내역 ${recordedCount}건도 함께 삭제돼요.` : head
  }

  const busy =
    save.isPending ||
    createCategory.isPending ||
    createRecurring.isPending ||
    saveOccurrence.isPending ||
    updateFrom.isPending ||
    updateRule.isPending ||
    makeRecurring.isPending ||
    // 지우기·반복 끄기·끝내기도 처리하는 동안에는 다른 버튼을 함께 누르지 못하게 한다
    remove.isPending ||
    deleteFrom.isPending ||
    skip.isPending ||
    endRule.isPending ||
    endAfter.isPending
  const warning = deleteWarning()
  const stopNotice = stopWarning()
  const seriesPattern = occurrence
    ? patternOf(occurrence.rule)
    : ruleTarget
      ? patternOf(ruleTarget)
      : null
  const seriesEnd = seriesPattern ? endLabel(seriesPattern) : null

  return (
    <dialog
      ref={dialogRef}
      className="sheet"
      aria-labelledby={`${ids}-title`}
      onClose={onClose}
      onClick={(event) => {
        // 바깥(배경)을 누르면 닫는다
        if (event.target === dialogRef.current) close()
      }}
    >
      <form className="sheet-body" onSubmit={submit} noValidate>
        <header className="sheet-head">
          <h2 id={`${ids}-title`}>
            {ruleTarget
              ? '자동 기록 고치기'
              : occurrence
                ? '자동 기록 내역 고치기'
                : entry
                  ? '내역 고치기'
                  : pendingItem
                    ? '보내기 전 내역 고치기'
                    : '새 내역'}
          </h2>
          <div className="sheet-head-actions">
            {/* 반복 등록·'직접 입력'으로 연 새 기록에는 두지 않는다 */}
            {onPaste && target.kind === 'new' && !target.recurring && !target.prefill && (
              <button
                type="button"
                className="text-button"
                onClick={() => {
                  onPaste()
                  close()
                }}
              >
                문자 붙여넣기
              </button>
            )}
            <button type="button" className="text-button" onClick={close}>
              닫기
            </button>
          </div>
        </header>

        {seriesPattern && (
          <div className="recurring-info">
            <p>
              자동 기록 · {scheduleLabel(seriesPattern)} · {monthLabel(monthOf(seriesPattern.anchorDate))}부터
              {seriesEnd && ` · ${seriesEnd}`}
            </p>
            {occurrence && stopFrom && (
              <button
                type="button"
                className="recurring-stop"
                onClick={stopRecurring}
                disabled={busy}
              >
                {confirmingStop ? '한 번 더 누르면 자동 기록 끄기' : '자동 기록 끄기'}
              </button>
            )}
          </div>
        )}
        {stopNotice && (
          <p className="delete-warning recurring-stop-warning" role="alert">
            {stopNotice}
          </p>
        )}

        <div className="type-toggle" role="radiogroup" aria-label="구분">
          {(['expense', 'income'] as const).map((value) => (
            <label key={value} className="type-option">
              <input
                type="radio"
                name="type"
                value={value}
                checked={type === value}
                onChange={() => changeType(value)}
              />
              <span>{value === 'expense' ? '지출' : '수입'}</span>
            </label>
          ))}
        </div>

        <OwnerPicker name={`${ids}-owner`} value={owner} onChange={setOwner} />

        <label className="amount-field" htmlFor={`${ids}-amount`}>
          <span className="field-label">금액</span>
          <span className="amount-input">
            <input
              ref={amountRef}
              id={`${ids}-amount`}
              inputMode="numeric"
              autoComplete="off"
              enterKeyHint="next"
              placeholder="0"
              value={amount === null ? '' : formatNumber(amount)}
              onChange={(event) => {
                const next = parseAmountInput(event.target.value)
                if (next === undefined) {
                  setAmountError(`금액은 ${formatWon(MAX_AMOUNT)}까지 입력할 수 있어요.`)
                  return
                }
                setAmountError(null)
                setAmount(next)
              }}
            />
          </span>
        </label>
        {amountError && (
          <p className="inline-error amount-error" role="alert">
            {amountError}
          </p>
        )}
        <div className="quick-amounts">
          {QUICK_AMOUNTS.map((quick) => (
            <button
              key={quick.value}
              type="button"
              className="quick"
              onClick={() => setAmount(addAmount(amount, quick.value))}
            >
              {quick.label}
            </button>
          ))}
          <button type="button" className="quick quick-clear" onClick={() => setAmount(null)}>
            지우기
          </button>
        </div>

        <fieldset className="chips">
          <legend className="field-label">카테고리</legend>
          {needsServer && (
            <p className="inline-error chips-unavailable" role="alert">
              {NEEDS_SERVER}
            </p>
          )}
          <div className="category-find">
            <input
              ref={categoryRef}
              aria-label="카테고리 찾기 또는 새 이름 입력"
              maxLength={CATEGORY_NAME_MAX}
              placeholder="찾거나 새 이름 입력"
              enterKeyHint="done"
              autoComplete="off"
              value={categoryText}
              onChange={(e) => setCategoryText(e.target.value)}
              onKeyDown={(e) => {
                if (e.key !== 'Enter') return
                // Enter로는 기록을 저장하지 않고 입력만 끝낸다(실수로 새 분류를 만들지 않게). 조합 중 Enter는 글자만 확정한다
                e.preventDefault()
                if (!e.nativeEvent.isComposing) e.currentTarget.blur()
              }}
            />
            {categoryText !== '' && (
              <button
                type="button"
                className="text-button"
                aria-label="카테고리 입력 지우기"
                onClick={() => {
                  setCategoryText('')
                  categoryRef.current?.focus()
                }}
              >
                지우기
              </button>
            )}
          </div>
          {shownChoices.map((category) => (
            <label key={category.id} className="chip">
              <input
                type="radio"
                name="category"
                value={category.id}
                checked={pickedId === category.id}
                onChange={() => chooseCategory(category.id)}
              />
              <span>{category.name}</span>
            </label>
          ))}
          <p className="category-find-note" role="status">
            {pick.kind === 'new' && newCategoryNote(type, pick.name)}
          </p>
          <p className="sr-only" role="status">
            {categoryText.trim() !== '' && `맞는 카테고리 ${shownChoices.length}개`}
          </p>
        </fieldset>
        {type === 'expense' && (
          <ExcludeCheck checked={excludeChecked} category={selectedCategory} onChange={setExcludeChecked} />
        )}

        <div className="fields">
          {!ruleTarget && (
            <label className="field">
              <span className="field-label">날짜</span>
              <input
                ref={dateRef}
                type="date"
                value={date}
                required
                onChange={(e) => changeDate(e.target.value)}
              />
            </label>
          )}
          <label className="field">
            <span className="field-label">결제수단 (선택)</span>
            <input
              list={`${ids}-payments`}
              maxLength={30}
              placeholder="현금, 카드"
              value={paymentMethod}
              onChange={(e) => setPaymentMethod(e.target.value)}
            />
            <datalist id={`${ids}-payments`}>
              {payments.map((p) => (
                <option key={p} value={p} />
              ))}
            </datalist>
          </label>
          {showsMerchant && (
            <label className="field field-wide">
              <span className="field-label">가맹점</span>
              <input
                maxLength={MERCHANT_MAX}
                autoComplete="off"
                value={merchant}
                onChange={(e) => setMerchant(e.target.value)}
              />
            </label>
          )}
          <label className="field field-wide">
            <span className="field-label">메모 (선택)</span>
            <input
              maxLength={200}
              placeholder="어디에 썼는지 적어 두세요"
              value={memo}
              onChange={(e) => setMemo(e.target.value)}
            />
          </label>
        </div>

        {(isNew || plainEntry) && (
          <RecurringFields
            mode="new"
            existing={plainEntry}
            enabled={recurring}
            onEnabledChange={setRecurring}
            frequency={frequency}
            monthEnd={monthEnd}
            onScheduleChange={changeSchedule}
            anchorDate={validDate ? date : null}
            today={today}
            endMonth={endMonth}
            onEndMonthChange={setEndMonth}
            minEndMonth={monthOf(validDate ? date : today)}
            fixedCost={canBeFixed ? fixedChecked : null}
            onFixedCostChange={setFixedChecked}
            pastCount={pastCount}
            dateError={dateError}
          />
        )}

        {ruleTarget && (
          <RecurringFields
            mode="rule"
            enabled
            onEnabledChange={() => {}}
            frequency={ruleTarget.frequency}
            monthEnd={ruleTarget.monthEnd}
            onScheduleChange={() => {}}
            anchorDate={ruleTarget.anchorDate}
            today={today}
            endMonth={endMonth}
            onEndMonthChange={setEndMonth}
            minEndMonth={monthOf(draft.date)}
            fixedCost={canBeFixed ? fixedChecked : null}
            onFixedCostChange={setFixedChecked}
            pastCount={0}
          />
        )}

        <p className="form-error" role="alert">
          {error}
        </p>

        {warning && (
          <p className="delete-warning" role="alert">
            {warning}
          </p>
        )}
        {deletesFromHere && confirmingDelete && (
          <div className="skip-occurrence">
            <button type="button" className="secondary-button" onClick={skipThis} disabled={busy}>
              이 회차만 건너뛰기
            </button>
            <p className="skip-occurrence-note">
              자동 기록은 그대로 이어지고, 건너뛴 회차는 휴지통에서 되살릴 수 있어요.
            </p>
          </div>
        )}

        {missingSeries ? (
          <p className="delete-warning" role="alert">
            이 자동 기록을 찾을 수 없어요. 닫았다가 다시 열어 주세요.
          </p>
        ) : ruleTarget ? (
          <footer className="sheet-actions">
            <button
              type="button"
              className="danger-button"
              onClick={deleteTx}
              disabled={busy}
            >
              {confirmingDelete ? '한 번 더 누르면 끝내기' : '자동 기록 끝내기'}
            </button>
            <button type="submit" className="primary-button" disabled={busy}>
              저장
            </button>
          </footer>
        ) : occurrence ? (
          <footer className="sheet-actions sheet-actions-occurrence">
            <button
              type="button"
              className="danger-button"
              onClick={deleteTx}
              disabled={busy}
            >
              {confirmingDelete
                ? deletesFromHere
                  ? '한 번 더 누르면 이후 모두 삭제'
                  : '한 번 더 누르면 삭제'
                : '삭제'}
            </button>
            <button type="submit" className="secondary-button" disabled={busy}>
              이 내역만 저장
            </button>
            {!outsideSeries && (
              <button type="button" className="primary-button" onClick={saveFromHere} disabled={busy}>
                이후 내역도 모두 바꾸기
              </button>
            )}
          </footer>
        ) : (
          <footer className="sheet-actions">
            {entry && (
              <button
                type="button"
                className="danger-button"
                onClick={deleteTx}
                disabled={busy}
              >
                {confirmingDelete ? '한 번 더 누르면 삭제' : '삭제'}
              </button>
            )}
            <button type="submit" className="primary-button" disabled={busy}>
              {recurring
                ? '자동 기록 등록'
                : entry
                  ? '고친 내용 저장'
                  : pendingItem
                    ? '다시 보내기'
                    : '저장'}
            </button>
          </footer>
        )}
      </form>
    </dialog>
  )
}
