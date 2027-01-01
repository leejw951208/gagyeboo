import {
  addMonths,
  activePeople,
  excludedCategoryNames,
  fixedCostRuleIds,
  formatWon,
  monthAlerts,
  monthOf,
  ownerLabel,
  shortWon,
  summarize,
  type CategoryMap,
  type IsoDate,
  type MonthEntry,
  type Person,
  type Transaction,
  type YearMonth,
} from '@gagyeboo/shared/ledger'
import { useQueryClient } from '@tanstack/react-query'
import { useCallback, useMemo, useState } from 'react'
import { AlertsSheet } from './components/AlertsSheet'
import { AllocationPanel } from './components/AllocationPanel'
import { AllocationSettings } from './components/AllocationSettings'
import { CategoryManager } from './components/CategoryManager'
import { EntryFilterBar } from './components/EntryFilterBar'
import { PeopleManager } from './components/PeopleManager'
import { RecurringManager } from './components/RecurringManager'
import { SearchSheet } from './components/SearchSheet'
import { StatsPanel } from './components/StatsPanel'
import { EntrySheet, type EntryTarget } from './components/EntrySheet'
import { PasteSheet } from './components/PasteSheet'
import { MenuList, MenuSheet, type MenuItem } from './components/Menu'
import { MonthNav } from './components/MonthNav'
import { MonthSummary } from './components/MonthSummary'
import { TransactionCalendar } from './components/TransactionCalendar'
import { TransactionList } from './components/TransactionList'
import { MoveLocalBanner } from './components/MoveLocalBanner'
import { OutboxBanner, QueuedNotice } from './components/OutboxBanner'
import { PendingSheet } from './components/PendingSheet'
import { PickBar } from './components/PickBar'
import { TrashNotice } from './components/TrashNotice'
import { TrashSheet } from './components/TrashSheet'
import {
  BellIcon,
  CalendarIcon,
  DownloadIcon,
  GridIcon,
  ListIcon,
  MenuIcon,
  PeopleIcon,
  PieIcon,
  RepeatIcon,
  SearchIcon,
  TrashIcon,
} from './components/icons'
import { browserStorage } from './data/moveLocal'
import { readSidePanel, writeSidePanel, type SidePanel } from './data/sidePanel'
import {
  useAllocation,
  useCategories,
  useCategoryUsage,
  useDeleteTransactions,
  useMonthEntries,
  useOutbox,
  usePaymentMethods,
  usePeople,
  useRecurringRules,
  useServerEvents,
  useToday,
  useTrash,
} from './data/queries'
import { newAlertCount, readSeenAt, seenAtOnOpen, writeSeenAt } from './lib/alerts'
import { transactionsToCsv } from './lib/csv'
import { NO_FILTER, filterEntries, filterSummary, isFiltering, type EntryFilter } from './lib/entryFilter'
import { ownerTotals } from './lib/ownerTotals'
import { isPendingEntry, pendingEntries } from './lib/pending'
import { canPick, pickedIds, togglePick } from './lib/picking'

type Panel = 'list' | 'allocation' | 'stats'


function downloadCsv(
  month: YearMonth,
  txs: readonly Transaction[],
  categories: CategoryMap,
  people: readonly Person[],
) {
  const blob = new Blob([transactionsToCsv(txs, categories, people)], { type: 'text/csv;charset=utf-8' })
  const url = URL.createObjectURL(blob)
  const link = document.createElement('a')
  link.href = url
  link.download = `가계부-${month}.csv`
  link.click()
  // Safari는 바로 해제하면 내려받기가 끊길 수 있다
  setTimeout(() => URL.revokeObjectURL(url), 1000)
}

export default function App() {
  // 오프라인 입력의 보낼 줄. 변경 알림(SSE)이 다시 붙으면 서버에 닿은 것이라 그때도 보낸다
  const outbox = useOutbox()
  useServerEvents(useQueryClient(), outbox.flush)
  const today = useToday()

  const currentMonth = monthOf(today)
  const [month, setMonth] = useState<YearMonth>(currentMonth)
  const [panel, setPanel] = useState<Panel>('list')
  // 넓은 화면 오른쪽 열에서 보는 칸(분배·통계). 마지막으로 고른 쪽을 이 기기에 기억한다
  const [sidePanel, setSidePanel] = useState<SidePanel>(() => readSidePanel(browserStorage()))
  // 내역 보기 방식. 앱을 열 때마다 달력으로 시작한다
  const [listView, setListView] = useState<'list' | 'calendar'>('calendar')
  // 달력에서 고르거나 방금 저장한 날. 없거나 다른 달이면 이번 달은 오늘, 지난·다음 달은 1일
  const [pickedDay, setPickedDay] = useState<IsoDate | null>(null)
  const [editing, setEditing] = useState<EntryTarget | null>(null)
  const [managing, setManaging] = useState(false)
  const [managingPeople, setManagingPeople] = useState(false)
  const [managingRecurring, setManagingRecurring] = useState(false)
  const [allocating, setAllocating] = useState(false)
  const [showingTrash, setShowingTrash] = useState(false)
  // 좁은 화면의 메뉴 창(넓은 화면은 왼쪽 칸에 늘 보인다)
  const [menuOpen, setMenuOpen] = useState(false)
  // 문자 붙여넣기 시트(새 기록 시트 머리의 '문자 붙여넣기'). '직접 입력'으로 연 기록 시트는 그 위에 뜬다
  const [pasting, setPasting] = useState(false)
  // 모든 달 검색 시트. 결과를 눌러 고치는 동안에도 열어 둔다(기록 시트가 그 위에 뜬다)
  const [searching, setSearching] = useState(false)
  // 내역 칸의 필터. 달을 바꿔도 그대로 두고, 저장하지 않아 앱을 다시 열면 풀린다
  const [chosenFilter, setFilter] = useState<EntryFilter>(NO_FILTER)
  // 필터 줄을 펼쳤는지. 접어도 걸린 필터는 그대로다(버튼의 점과 목록 위 요약 줄로 보인다)
  const [filterOpen, setFilterOpen] = useState(false)
  // 여러 건 지우기로 고른 내역 id. null이면 고르는 중이 아니다(목록 보기에서만 고른다)
  const [picked, setPicked] = useState<ReadonlySet<string> | null>(null)
  // 방금 휴지통으로 보낸 내역(여러 건 지우기, 반복 회차 건너뛰기). 되돌리기 안내를 띄운다.
  // key는 새로 지울 때마다 안내를 처음부터 다시 띄우려는 것
  const [trashed, setTrashed] = useState<{ ids: string[]; message: string; key: number } | null>(
    null,
  )
  const closeTrashNotice = useCallback(() => setTrashed(null), [])
  // 누른 보내기 전 내역(보낼 줄의 id). 작은 시트로 지우기·고쳐서 다시 보내기
  const [pendingOpen, setPendingOpen] = useState<string | null>(null)
  // 새 내역을 보낼 줄에 넣었다는 안내('연결되면 보낼게요.'). key는 다시 넣을 때 안내를 처음부터 띄우려는 것
  const [queuedKey, setQueuedKey] = useState<number | null>(null)
  const closeQueuedNotice = useCallback(() => setQueuedKey(null), [])
  const deleteMany = useDeleteTransactions()
  // 반복 항목 화면에서 항목을 고치러 갔으면, 기록 화면을 닫을 때 반복 항목 화면으로 돌아온다
  const [returnToRecurring, setReturnToRecurring] = useState(false)
  // 이 기기에서 마지막으로 알림을 연 시각. 저장소를 못 쓰면 앱을 켜 둔 동안만 기억한다
  const [alertsSeenAt, setAlertsSeenAt] = useState(() => readSeenAt(browserStorage()))
  // 알림 시트. seenBefore는 이번에 열기 전 연 시각(그보다 늦은 알림을 굵게 보인다)
  const [alertsOpen, setAlertsOpen] = useState<{ seenBefore: number | null } | null>(null)

  const categories = useCategories()
  const people = usePeople()
  // 필터로 고른 사람이 그 사이 완전히 지워졌으면 사람 필터를 푼다
  const filter =
    chosenFilter.owner === null || ownerLabel(chosenFilter.owner, people) !== '' || people.length === 0
      ? chosenFilter
      : { ...chosenFilter, owner: null }
  const usage = useCategoryUsage()
  const paymentMethods = usePaymentMethods()
  const trash = useTrash()
  const rulesQuery = useRecurringRules()
  const entriesQuery = useMonthEntries(month, today)
  const rules = rulesQuery.data ?? []
  const ruleIds = useMemo(() => new Set(rules.map((r) => r.id)), [rules])
  const fixedRuleIds = useMemo(() => fixedCostRuleIds(rules), [rules])
  const entries = entriesQuery.data ?? []
  const previousEntries = useMonthEntries(addMonths(month, -1), today).data ?? []
  const thisMonthEntries = useMonthEntries(currentMonth, today).data ?? []
  const monthAllocation = useAllocation(month).data?.allocation ?? null
  const currentAllocation = useAllocation(currentMonth).data?.allocation ?? null
  // 화면의 바탕(분류·이 달 내역·반복)을 못 불러오면 알린다. 서버가 꺼져 있으면 연결 안내가 나온다
  const loadError = [categories, entriesQuery, rulesQuery].find((q) => q.error)?.error ?? null
  // 분류 목록을 한 번도 받지 못한 기기(기기에 둔 목록도 없음). 기록 시트가 적을 수 없다고 알린다
  const needsServer = categories.data === undefined && categories.isError

  // 이번 달 알림. 다른 기기가 기록해 변경 알림(SSE)으로 다시 불러오면 목록·배지도 다시 계산된다
  const alerts = useMemo(
    () =>
      monthAlerts({
        entries: thisMonthEntries,
        categories: categories.data ?? [],
        people,
        rules,
        allocation: currentAllocation,
        today,
      }),
    [thisMonthEntries, categories.data, people, rules, currentAllocation, today],
  )
  const newAlerts = newAlertCount(alerts, alertsSeenAt)

  /** 지금 보이는 알림을 모두 읽음으로 적는다. 열 때와, 연 동안 새로 온 알림까지 닫을 때 한 번 더 */
  function markAlertsSeen() {
    const at = seenAtOnOpen(alerts, Date.now())
    writeSeenAt(browserStorage(), at)
    setAlertsSeenAt(at)
  }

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

  // 내역 칸(목록·달력)에 보이는 내역. 왼쪽 월 요약·분배·통계는 거르지 않은 entries를 쓴다
  const filtering = isFiltering(filter)
  const shown = filtering ? filterEntries(entries, filter, ruleIds) : entries
  // 보내기 전 내역(보낼 줄)은 내역 칸에만 더한다. 월 요약·분배·통계·알림·CSV는 서버 내역(entries)만 받고,
  // 목록·달력의 일별 합계와 거른 요약은 보내기 전 내역을 세지 않는다(lib/pending.ts countsInTotals)
  const pendingRows = pendingEntries(outbox.items, month, entries)
  const displayed = [...shown, ...(filtering ? filterEntries(pendingRows, filter, ruleIds) : pendingRows)]
  const shownSummary = filtering ? filterSummary(displayed, categories.byId) : null
  const pendingItem = outbox.items.find((item) => item.id === pendingOpen) ?? null

  // 여러 건 지우기는 거른 목록에서 고른다(보이는 것만 지운다). 예정·보내기 전 내역은 고를 수 없다
  const toDelete = picked ? pickedIds(shown, picked) : []

  /** 고르기를 끝낸다. 달을 바꾸거나 다른 탭·달력으로 가도 푼다 */
  function stopPicking() {
    setPicked(null)
    deleteMany.reset()
  }

  function deletePicked() {
    const ids = toDelete
    if (ids.length === 0) return
    deleteMany.mutate(ids, {
      onSuccess: () => {
        setPicked(null)
        setTrashed({ ids, message: `${ids.length}건을 휴지통으로 옮겼어요`, key: Date.now() })
      },
    })
  }

  /** 내역 줄을 눌렀을 때: 보내기 전 내역이면 작은 시트, 아니면 기록 시트로 고친다 */
  function openEntry(entry: MonthEntry) {
    if (isPendingEntry(entry)) setPendingOpen(entry.id)
    else setEditing({ kind: 'entry', entry })
  }

  function switchSidePanel(next: SidePanel) {
    setSidePanel(next)
    writeSidePanel(browserStorage(), next)
  }

  function switchPanel(next: Panel) {
    if (next !== panel) stopPicking()
    setPanel(next)
  }

  const menuItems: MenuItem[] = [
    {
      icon: <GridIcon />,
      label: '카테고리',
      value: categories.data ? `${categories.data.length}개` : '',
      onSelect: () => setManaging(true),
    },
    {
      icon: <PeopleIcon />,
      label: '사람',
      value: people.length > 0 ? `${activePeople(people).length}명` : '',
      onSelect: () => setManagingPeople(true),
    },
    {
      icon: <RepeatIcon />,
      label: '자동 기록',
      value: rulesQuery.data ? `${rules.length}개` : '',
      onSelect: () => setManagingRecurring(true),
    },
    {
      // 그 달에 예산이 없으면 누를 수 없다. 시작은 예산 칸의 '예산 시작하기'에서 한다
      icon: <PieIcon />,
      label: '예산 정하기',
      value: monthAllocation
        ? shortWon(monthAllocation.lines.reduce((sum, line) => sum + line.amount, 0))
        : '',
      disabled: !monthAllocation,
      onSelect: () => setAllocating(true),
    },
    {
      icon: <TrashIcon />,
      label: '휴지통',
      value: trash.data ? `${trash.data.length}건` : '',
      onSelect: () => setShowingTrash(true),
    },
    {
      icon: <DownloadIcon />,
      label: '엑셀용 파일 받기',
      value: 'CSV',
      disabled: txs.length === 0,
      onSelect: () => downloadCsv(month, txs, categories.byId, people),
    },
  ]

  return (
    <div className="app">
      <aside className="sidebar">
        <MoveLocalBanner />
        <header className="masthead">
          <div className="masthead-tools">
            <button
              type="button"
              className="alert-button"
              aria-label={newAlerts > 0 ? `알림, 새 알림 ${newAlerts}개` : '알림'}
              onClick={() => {
                setAlertsOpen({ seenBefore: alertsSeenAt })
                markAlertsSeen()
              }}
            >
              <BellIcon />
              {newAlerts > 0 && (
                <span className="alert-count" aria-hidden="true">
                  {newAlerts}
                </span>
              )}
            </button>
            <button
              type="button"
              className="alert-button menu-button"
              aria-label="메뉴"
              onClick={() => setMenuOpen(true)}
            >
              <MenuIcon />
            </button>
          </div>
          <div className="plate">
            <p className="brand">가계부</p>
            <MonthNav
              month={month}
              currentMonth={currentMonth}
              onChange={(next) => {
                setMonth(next)
                setPickedDay(null)
                stopPicking()
              }}
            />
          </div>
        </header>
        <div className="panel-switch" role="group" aria-label="보기">
          <button type="button" aria-pressed={panel === 'list'} onClick={() => switchPanel('list')}>
            내역
          </button>
          <button
            type="button"
            aria-pressed={panel === 'allocation'}
            onClick={() => switchPanel('allocation')}
          >
            예산
          </button>
          <button
            type="button"
            aria-pressed={panel === 'stats'}
            onClick={() => switchPanel('stats')}
          >
            통계
          </button>
        </div>
        <div className="sidebar-paper">
          <MonthSummary
            totals={totals}
            previous={previousTotals}
            planned={plannedTotals}
            excludedNames={excludedCategoryNames(txs, categories.byId)}
            ownerTotals={ownerTotals(txs, categories.byId, people, month)}
          />
          <div className="sidebar-menu">
            <MenuList items={menuItems} />
          </div>
          {loadError && (
            <p className="notice" role="alert">
              {loadError.message}
            </p>
          )}
        </div>
      </aside>

      <main className="main">
        <section className="panel panel-list" data-active={panel === 'list'} aria-labelledby="h-list">
          <div className="panel-head">
            <h2 id="h-list" className="panel-title">
              내역
            </h2>
            <div className="panel-tools">
              {/* 여러 건 지우기는 목록 보기에서만 고른다 */}
              {listView === 'list' && (
                <button
                  type="button"
                  className="pick-toggle"
                  aria-pressed={picked !== null}
                  disabled={picked === null && !canPick(shown)}
                  onClick={() => (picked ? stopPicking() : setPicked(new Set()))}
                >
                  선택
                </button>
              )}
              <button
                type="button"
                className="pick-toggle filter-toggle"
                aria-expanded={filterOpen}
                aria-controls="entry-filter"
                onClick={() => setFilterOpen(!filterOpen)}
              >
                필터
                {filtering && (
                  <>
                    <span className="filter-dot" aria-hidden="true" />
                    <span className="sr-only"> 걸림</span>
                  </>
                )}
              </button>
              <button
                type="button"
                className="row-icon"
                aria-label="검색"
                onClick={() => setSearching(true)}
              >
                <SearchIcon />
              </button>
              <button
                type="button"
                className="row-icon"
                aria-label={listView === 'list' ? '달력으로 보기' : '목록으로 보기'}
                onClick={() => {
                  stopPicking()
                  setListView(listView === 'list' ? 'calendar' : 'list')
                }}
              >
                {listView === 'list' ? <CalendarIcon /> : <ListIcon />}
              </button>
            </div>
          </div>
          {filterOpen && (
            <EntryFilterBar
              id="entry-filter"
              month={month}
              filter={filter}
              onChange={setFilter}
              categories={categories.data ?? []}
              categoryMap={categories.byId}
              paymentMethods={paymentMethods.data ?? []}
            />
          )}
          <OutboxBanner items={outbox.items} flushing={outbox.flushing} onFlush={outbox.flush} />
          {shownSummary && (
            // 거른 내역 N건 · 지출 X원 · 수입 Y원 · 필터 지우기. 좁으면 · 자리에서 줄을 바꾼다
            <p className="filter-summary">
              <span role="status">
                <span className="nowrap">거른 내역 {shownSummary.count}건</span> ·{' '}
                <span className="nowrap">지출 {formatWon(shownSummary.expense)}</span> ·{' '}
                <span className="nowrap">수입 {formatWon(shownSummary.income)}</span>
              </span>{' '}
              ·{' '}
              <button type="button" className="text-button" onClick={() => setFilter(NO_FILTER)}>
                필터 지우기
              </button>
            </p>
          )}
          {listView === 'list' ? (
            <TransactionList
              transactions={displayed}
              categories={categories.byId}
              ruleIds={ruleIds}
              onSelect={openEntry}
              picked={picked}
              onTogglePick={(entry) => setPicked((current) => current && togglePick(current, entry))}
              filtered={filtering}
            />
          ) : (
            <TransactionCalendar
              month={month}
              today={today}
              transactions={displayed}
              categories={categories.byId}
              ruleIds={ruleIds}
              filtered={filtering}
              selected={
                pickedDay && monthOf(pickedDay) === month
                  ? pickedDay
                  : month === currentMonth
                    ? today
                    : `${month}-01`
              }
              onSelectDay={setPickedDay}
              onSelect={openEntry}
              onAdd={(date) => setEditing({ kind: 'new', recurring: false, date })}
            />
          )}
        </section>

        {/* 넓은 화면에서는 오른쪽 열 맨 위 '예산 | 통계'로 둘 중 하나를 본다(좁은 화면은 위의 탭을 쓴다) */}
        <div className="side-panels">
          <div className="side-switch" role="group" aria-label="오른쪽 칸">
            <button
              type="button"
              aria-pressed={sidePanel === 'allocation'}
              onClick={() => switchSidePanel('allocation')}
            >
              예산
            </button>
            <button
              type="button"
              aria-pressed={sidePanel === 'stats'}
              onClick={() => switchSidePanel('stats')}
            >
              통계
            </button>
          </div>
          <section
            className="panel panel-allocation"
            data-active={panel === 'allocation'}
            data-side={sidePanel === 'allocation'}
            aria-labelledby="h-allocation"
          >
            <h2 id="h-allocation" className="panel-title">
              예산
            </h2>
            <AllocationPanel
              month={month}
              currentMonth={currentMonth}
              today={today}
              entries={entries}
              categories={categories.byId}
              fixedRuleIds={fixedRuleIds}
              onOpenSettings={() => setAllocating(true)}
            />
          </section>
          <section
            className="panel panel-stats"
            data-active={panel === 'stats'}
            data-side={sidePanel === 'stats'}
            aria-labelledby="h-stats"
          >
            <h2 id="h-stats" className="panel-title">
              통계
            </h2>
            <StatsPanel
              month={month}
              today={today}
              entries={entries}
              categories={categories.byId}
              fixedRuleIds={fixedRuleIds}
            />
          </section>
        </div>
      </main>

      {/* 고르는 동안은 아래 막대가 그 자리를 쓴다 */}
      {!picked && (
        <button
          type="button"
          className="record-button"
          aria-label="새 내역 기록"
          onClick={() => setEditing({ kind: 'new', recurring: false })}
        >
          <span aria-hidden="true">+</span>기록
        </button>
      )}

      {(picked || trashed || queuedKey !== null) && (
        // 보낼 줄 안내·되돌리기 안내와 고르기 막대를 아래에 쌓는다. 기록 버튼이 보일 때는 그 위로 올린다
        <div className="float-stack" data-raised={!picked}>
          {queuedKey !== null && <QueuedNotice key={queuedKey} onDone={closeQueuedNotice} />}
          {trashed && (
            <TrashNotice
              key={trashed.key}
              ids={trashed.ids}
              message={trashed.message}
              onDone={closeTrashNotice}
            />
          )}
          {picked && (
            <PickBar
              count={toDelete.length}
              pending={deleteMany.isPending}
              error={deleteMany.error?.message ?? null}
              onDelete={deletePicked}
              onCancel={stopPicking}
            />
          )}
        </div>
      )}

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
          onSkipped={(id) =>
            setTrashed({ ids: [id], message: '이 회차를 건너뛰었어요', key: Date.now() })
          }
          onPaste={() => setPasting(true)}
          outbox={outbox}
          onQueued={() => setQueuedKey(Date.now())}
          needsServer={needsServer}
        />
      )}

      {pendingItem && (
        <PendingSheet
          item={pendingItem}
          categories={categories.byId}
          onDelete={() => outbox.remove(pendingItem.id)}
          onEdit={() => setEditing({ kind: 'pending', item: pendingItem })}
          onClose={() => setPendingOpen(null)}
        />
      )}

      {pasting && (
        <PasteSheet
          categories={categories.data ?? []}
          usage={usage.data ?? {}}
          paymentMethods={paymentMethods.data ?? []}
          today={today}
          onClose={() => setPasting(false)}
          onSaved={(latestDate) => {
            // 만든 내역이 있으면 가장 늦은 거래일의 달로 옮긴다(기록 시트의 저장과 같다)
            if (latestDate === null) return
            setMonth(monthOf(latestDate))
            setPickedDay(latestDate)
          }}
          onManual={(card) =>
            setEditing({
              kind: 'new',
              recurring: false,
              date: card.date,
              prefill: { type: card.type, merchant: card.merchant, paymentMethod: card.paymentMethod },
            })
          }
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
          month={month}
          allocation={monthAllocation}
          readOnly={month < currentMonth}
          today={today}
          onClose={() => setAllocating(false)}
        />
      )}

      {managing && (
        <CategoryManager categories={categories.data ?? []} onClose={() => setManaging(false)} />
      )}

      {managingPeople && <PeopleManager people={people} onClose={() => setManagingPeople(false)} />}

      {alertsOpen && (
        <AlertsSheet
          alerts={alerts}
          categories={categories.byId}
          seenBefore={alertsOpen.seenBefore}
          today={today}
          onClose={() => {
            markAlertsSeen()
            setAlertsOpen(null)
          }}
        />
      )}

      {searching && (
        <SearchSheet
          categories={categories.byId}
          ruleIds={ruleIds}
          today={today}
          onSelect={(entry) => setEditing({ kind: 'entry', entry })}
          onClose={() => setSearching(false)}
        />
      )}

      {showingTrash && (
        <TrashSheet
          categories={categories.byId}
          ruleIds={ruleIds}
          today={today}
          onClose={() => setShowingTrash(false)}
        />
      )}

      {menuOpen && <MenuSheet items={menuItems} onClose={() => setMenuOpen(false)} />}
    </div>
  )
}
