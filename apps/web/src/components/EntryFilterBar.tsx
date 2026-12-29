import {
  SHARED_OWNER,
  ownerLabel,
  peopleInMonth,
  type Category,
  type CategoryMap,
  type Owner,
  type TransactionType,
  type YearMonth,
} from '@gagyeboo/shared/ledger'
import { useId } from 'react'
import { usePeople } from '../data/queries'
import {
  categoryChoices,
  paymentChoices,
  withType,
  type EntryFilter,
  type PaymentFilter,
  type RecurringFilter,
} from '../lib/entryFilter'

interface Props {
  id: string
  /** 보는 달. 그 전에 뺀 사람은 고르기에 두지 않는다 */
  month: YearMonth
  filter: EntryFilter
  onChange: (next: EntryFilter) => void
  categories: readonly Category[]
  categoryMap: CategoryMap
  /** 지금까지 쓴 결제수단 라벨(최근에 쓴 것부터) */
  paymentMethods: readonly string[]
}

const TYPES: { value: TransactionType | null; label: string }[] = [
  { value: null, label: '전체' },
  { value: 'expense', label: '지출' },
  { value: 'income', label: '수입' },
]

/** 자동 기록만·자동 기록 제외: 하나를 켜면 다른 하나는 꺼지고, 켜진 것을 다시 누르면 모두로 돌아간다 */
const RECURRING_CHOICES: { value: Exclude<RecurringFilter, 'all'>; label: string }[] = [
  { value: 'only', label: '자동 기록만' },
  { value: 'exclude', label: '자동 기록 제외' },
]

// 결제수단 고르기 값. 라벨은 사용자가 적은 글이라 앞에 머리를 붙여 '모두'·'없음'과 겹치지 않게 한다
const PAY_ALL = 'all'
const PAY_NONE = 'none'
const PAY_LABEL = 'label:'

function paymentValue(payment: PaymentFilter): string {
  if (payment.kind === 'all') return PAY_ALL
  if (payment.kind === 'none') return PAY_NONE
  return `${PAY_LABEL}${payment.label}`
}

function paymentOf(value: string): PaymentFilter {
  if (value === PAY_NONE) return { kind: 'none' }
  if (value.startsWith(PAY_LABEL)) return { kind: 'label', label: value.slice(PAY_LABEL.length) }
  return { kind: 'all' }
}

/**
 * 내역 칸 머리의 '필터'를 누르면 펼쳐지는 줄: 유형(전체·지출·수입), 자동 기록만·자동 기록 제외(둘 중 하나만), 사람(전체·공용·사람들),
 * 분류, 결제수단.
 * 고르는 즉시 목록·달력에 걸린다
 */
export function EntryFilterBar({
  id,
  month,
  filter,
  onChange,
  categories,
  categoryMap,
  paymentMethods,
}: Props) {
  const name = useId()
  const people = usePeople()
  // 전체 다음 공용·사람. 지금 고른 사람은 그 달에 없어도 남겨 걸린 조건이 보이게 한다
  const owners = new Set<Owner>([SHARED_OWNER, ...peopleInMonth(people, month).map((p) => p.id)])
  if (filter.owner !== null) owners.add(filter.owner)
  const ownerOptions: { value: Owner | null; label: string }[] = [
    { value: null, label: '전체' },
    ...[...owners].map((owner) => ({ value: owner, label: ownerLabel(owner, people) })),
  ]
  const choices = categoryChoices(categories, filter.type)
  const groups: { type: TransactionType; label: string }[] =
    filter.type === null
      ? [
          { type: 'expense', label: '지출' },
          { type: 'income', label: '수입' },
        ]
      : []
  // 지운 분류를 골라 두었으면 목록에 없으니 그 자리를 남겨 지금 걸린 조건이 보이게 한다
  const missingCategory =
    filter.categoryId !== null && !choices.some((c) => c.id === filter.categoryId)
  const option = (c: Category) => (
    <option key={c.id} value={c.id}>
      {c.name}
    </option>
  )

  return (
    <div id={id} className="filter-bar" role="group" aria-label="필터">
      <div className="filter-line">
        <div className="filter-types" role="radiogroup" aria-label="유형">
          {TYPES.map((t) => (
            <label key={t.label} className="filter-type">
              <input
                type="radio"
                name={name}
                checked={filter.type === t.value}
                onChange={() => onChange(withType(filter, t.value, categoryMap))}
              />
              <span>{t.label}</span>
            </label>
          ))}
        </div>
        <div className="filter-recurrings">
          {RECURRING_CHOICES.map((r) => (
            <label key={r.value} className="chip filter-recurring">
              <input
                type="checkbox"
                checked={filter.recurring === r.value}
                onChange={(event) =>
                  onChange({ ...filter, recurring: event.target.checked ? r.value : 'all' })
                }
              />
              <span>{r.label}</span>
            </label>
          ))}
        </div>
      </div>
      <div className="filter-line filter-owner-line">
        <span id={`${name}-owner`} className="filter-label">
          사람
        </span>
        <div className="filter-types filter-owners" role="radiogroup" aria-labelledby={`${name}-owner`}>
          {ownerOptions.map((o) => (
            <label key={o.value ?? 'all'} className="filter-type">
              <input
                type="radio"
                name={`${name}-owner-choice`}
                checked={filter.owner === o.value}
                onChange={() => onChange({ ...filter, owner: o.value })}
              />
              <span>{o.label}</span>
            </label>
          ))}
        </div>
      </div>
      <div className="filter-line filter-selects">
        <select
          className="filter-select"
          aria-label="카테고리"
          data-chosen={filter.categoryId !== null}
          value={filter.categoryId ?? ''}
          onChange={(event) => onChange({ ...filter, categoryId: event.target.value || null })}
        >
          <option value="">모든 카테고리</option>
          {groups.length > 0
            ? groups.map((g) => (
                <optgroup key={g.type} label={g.label}>
                  {choices.filter((c) => c.type === g.type).map(option)}
                </optgroup>
              ))
            : choices.map(option)}
          {missingCategory && (
            <option value={filter.categoryId!}>
              {categoryMap.get(filter.categoryId!)?.name ?? '카테고리 없음'}
            </option>
          )}
        </select>
        <select
          className="filter-select"
          aria-label="결제수단"
          data-chosen={filter.payment.kind !== 'all'}
          value={paymentValue(filter.payment)}
          onChange={(event) => onChange({ ...filter, payment: paymentOf(event.target.value) })}
        >
          <option value={PAY_ALL}>모든 결제수단</option>
          {paymentChoices(paymentMethods, filter).map((label) => (
            <option key={label} value={`${PAY_LABEL}${label}`}>
              {label}
            </option>
          ))}
          <option value={PAY_NONE}>결제수단 없음</option>
        </select>
      </div>
    </div>
  )
}
