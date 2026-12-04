import {
  addMonths,
  excludedCategoryNames,
  monthOf,
  summarize,
  type CategoryMap,
  type IsoDate,
  type Transaction,
  type YearMonth,
} from '@gagyeboo/shared/ledger'
import { useQueryClient } from '@tanstack/react-query'
import { useMemo, useState } from 'react'
import { AllocationPanel } from './components/AllocationPanel'
import { AllocationSettings } from './components/AllocationSettings'
import { CategoryBreakdown } from './components/CategoryBreakdown'
import { CategoryManager } from './components/CategoryManager'
import { RecurringManager } from './components/RecurringManager'
import { EntrySheet, type EntryTarget } from './components/EntrySheet'
import { MagicSparkles } from './components/MagicSparkles'
import { MonthNav } from './components/MonthNav'
import { MonthSummary } from './components/MonthSummary'
import { TransactionCalendar } from './components/TransactionCalendar'
import { TransactionList } from './components/TransactionList'
import { MoveLocalBanner } from './components/MoveLocalBanner'
import { CalendarIcon, ListIcon } from './components/icons'
import {
  useAllocation,
  useCategories,
  useCategoryUsage,
  useMonthEntries,
  usePaymentMethods,
  useRecurringRules,
  useServerEvents,
  useToday,
} from './data/queries'
import { transactionsToCsv } from './lib/csv'

type Panel = 'list' | 'allocation' | 'categories'


function downloadCsv(month: YearMonth, txs: readonly Transaction[], categories: CategoryMap) {
  const blob = new Blob([transactionsToCsv(txs, categories)], { type: 'text/csv;charset=utf-8' })
  const url = URL.createObjectURL(blob)
  const link = document.createElement('a')
  link.href = url
  link.download = `가계부-${month}.csv`
  link.click()
  // Safari는 바로 해제하면 내려받기가 끊길 수 있다
  setTimeout(() => URL.revokeObjectURL(url), 1000)
}

export default function App() {
  useServerEvents(useQueryClient())
  const today = useToday()

  const currentMonth = monthOf(today)
  const [month, setMonth] = useState<YearMonth>(currentMonth)
  const [panel, setPanel] = useState<Panel>('list')
  // 내역 보기 방식. 앱을 열 때마다 달력으로 시작한다
  const [listView, setListView] = useState<'list' | 'calendar'>('calendar')
  // 달력에서 고르거나 방금 저장한 날. 없거나 다른 달이면 이번 달은 오늘, 지난·다음 달은 1일
  const [pickedDay, setPickedDay] = useState<IsoDate | null>(null)
  const [editing, setEditing] = useState<EntryTarget | null>(null)
  const [managing, setManaging] = useState(false)
  const [managingRecurring, setManagingRecurring] = useState(false)
  const [allocating, setAllocating] = useState(false)
  // 반복 항목 화면에서 항목을 고치러 갔으면, 기록 화면을 닫을 때 반복 항목 화면으로 돌아온다
  const [returnToRecurring, setReturnToRecurring] = useState(false)

  const categories = useCategories()
  const usage = useCategoryUsage()
  const paymentMethods = usePaymentMethods()
  const rulesQuery = useRecurringRules()
  const entriesQuery = useMonthEntries(month, today)
  const rules = rulesQuery.data ?? []
  const ruleIds = useMemo(() => new Set(rules.map((r) => r.id)), [rules])
  const entries = entriesQuery.data ?? []
  const previousEntries = useMonthEntries(addMonths(month, -1), today).data ?? []
  const thisMonthEntries = useMonthEntries(currentMonth, today).data ?? []
  const monthAllocation = useAllocation(month).data?.allocation ?? null
  // 화면의 바탕(분류·이 달 내역·반복)을 못 불러오면 알린다. 서버가 꺼져 있으면 연결 안내가 나온다
  const loadError = [categories, entriesQuery, rulesQuery].find((q) => q.error)?.error ?? null

  // 예정(날짜가 오기 전의 반복 회차)은 목록에만 보이고 합계·통계·CSV에서는 뺀다
  const txs = entries.filter((e) => !e.planned)
  const previousTxs = previousEntries.filter((e) => !e.planned)
  const totals = summarize(txs, categories.byId)
  const plannedTotals = summarize(
    entries.filter((e) => e.planned),
    categories.byId,
  )
  // 이번 달에 실제 기록이 없으면(예정만 있는 미래 달 등) 지난달과 비교하지 않는다
  const previousTotals =
    txs.length > 0 && previousTxs.length > 0 ? summarize(previousTxs, categories.byId) : null

  return (
    <div className="app">
      <aside className="sidebar">
        <MoveLocalBanner />
        <header className="masthead">
          <p className="brand">가계부</p>
          <MonthNav
            month={month}
            currentMonth={currentMonth}
            onChange={(next) => {
              setMonth(next)
              setPickedDay(null)
            }}
          />
        </header>
        <MonthSummary
          totals={totals}
          previous={previousTotals}
          planned={plannedTotals}
          excludedNames={excludedCategoryNames(txs, categories.byId)}
        />
        <div className="sidebar-foot">
          <button type="button" className="text-button" onClick={() => setManaging(true)}>
            분류 관리
          </button>
          <button
            type="button"
            className="text-button"
            onClick={() => setManagingRecurring(true)}
          >
            반복 항목
          </button>
          {/* 그 달에 분배가 없으면 누를 수 없다. 시작은 분배 칸의 '기본 항목으로 시작'에서 한다 */}
          <button
            type="button"
            className="text-button"
            disabled={!monthAllocation}
            onClick={() => setAllocating(true)}
          >
            분배 설정
          </button>
          <button
            type="button"
            className="text-button"
            disabled={txs.length === 0}
            onClick={() => downloadCsv(month, txs, categories.byId)}
          >
            이 달 내역 CSV로 받기
          </button>
          {loadError && (
            <p className="notice" role="alert">
              {loadError.message}
            </p>
          )}
        </div>
      </aside>

      <main className="main">
        <div className="panel-switch" role="group" aria-label="보기">
          <button type="button" aria-pressed={panel === 'list'} onClick={() => setPanel('list')}>
            내역
          </button>
          <button
            type="button"
            aria-pressed={panel === 'allocation'}
            onClick={() => setPanel('allocation')}
          >
            분배
          </button>
          <button
            type="button"
            aria-pressed={panel === 'categories'}
            onClick={() => setPanel('categories')}
          >
            분류별 지출
          </button>
        </div>

        <section className="panel panel-list" data-active={panel === 'list'} aria-labelledby="h-list">
          <div className="panel-head">
            <h2 id="h-list" className="panel-title">
              내역
            </h2>
            <button
              type="button"
              className="row-icon"
              aria-label={listView === 'list' ? '달력으로 보기' : '목록으로 보기'}
              onClick={() => setListView(listView === 'list' ? 'calendar' : 'list')}
            >
              {listView === 'list' ? <CalendarIcon /> : <ListIcon />}
            </button>
          </div>
          {listView === 'list' ? (
            <TransactionList
              transactions={entries}
              categories={categories.byId}
              ruleIds={ruleIds}
              onSelect={(entry) => setEditing({ kind: 'entry', entry })}
            />
          ) : (
            <TransactionCalendar
              month={month}
              today={today}
              transactions={entries}
              categories={categories.byId}
              ruleIds={ruleIds}
              selected={
                pickedDay && monthOf(pickedDay) === month
                  ? pickedDay
                  : month === currentMonth
                    ? today
                    : `${month}-01`
              }
              onSelectDay={setPickedDay}
              onSelect={(entry) => setEditing({ kind: 'entry', entry })}
              onAdd={(date) => setEditing({ kind: 'new', recurring: false, date })}
            />
          )}
        </section>

        {/* 넓은 화면에서는 오른쪽 열에 분배 → 분류별 지출 순으로 쌓는다 */}
        <div className="side-panels">
          <section
            className="panel panel-allocation"
            data-active={panel === 'allocation'}
            aria-labelledby="h-allocation"
          >
            <h2 id="h-allocation" className="panel-title">
              분배
            </h2>
            <AllocationPanel
              month={month}
              currentMonth={currentMonth}
              today={today}
              entries={entries}
              onOpenSettings={() => setAllocating(true)}
            />
          </section>
          <section
            className="panel panel-categories"
            data-active={panel === 'categories'}
            aria-labelledby="h-categories"
          >
            <h2 id="h-categories" className="panel-title">
              분류별 지출
            </h2>
            <CategoryBreakdown transactions={txs} categories={categories.byId} />
          </section>
        </div>
      </main>

      <button
        type="button"
        className="record-button"
        aria-label="새 내역 기록"
        onClick={() => setEditing({ kind: 'new', recurring: false })}
      >
        <span aria-hidden="true">+</span>기록
      </button>

      {editing && (
        <EntrySheet
          target={editing}
          categories={categories.data ?? []}
          usage={usage.data ?? {}}
          paymentMethods={paymentMethods.data ?? []}
          rules={rules}
          today={today}
          onClose={() => {
            setEditing(null)
            if (returnToRecurring) {
              setReturnToRecurring(false)
              setManagingRecurring(true)
            }
          }}
          onSaved={(savedDate) => {
            // 저장한 날짜의 달로 옮기고, 달력에서는 그 날을 고른다
            setMonth(monthOf(savedDate))
            setPickedDay(savedDate)
          }}
        />
      )}

      {managingRecurring && (
        <RecurringManager
          rules={rules}
          categories={categories.byId}
          monthEntries={thisMonthEntries}
          today={today}
          onClose={() => setManagingRecurring(false)}
          onAdd={() => {
            setManagingRecurring(false)
            setEditing({ kind: 'new', recurring: true })
          }}
          onEdit={(rule) => {
            setManagingRecurring(false)
            setReturnToRecurring(true)
            setEditing({ kind: 'rule', rule })
          }}
        />
      )}

      {allocating && monthAllocation && (
        <AllocationSettings
          allocation={monthAllocation}
          categories={categories.data ?? []}
          readOnly={month < currentMonth}
          today={today}
          onClose={() => setAllocating(false)}
        />
      )}

      {managing && (
        <CategoryManager categories={categories.data ?? []} onClose={() => setManaging(false)} />
      )}

      <MagicSparkles />
    </div>
  )
}
