import { useQueryClient } from '@tanstack/react-query'
import { useState } from 'react'
import { CategoryBreakdown } from './components/CategoryBreakdown'
import { EntrySheet } from './components/EntrySheet'
import { BrandMark, DownloadIcon, PlusIcon } from './components/Icons'
import { MonthNav } from './components/MonthNav'
import { MonthSummary } from './components/MonthSummary'
import { TransactionList } from './components/TransactionList'
import {
  isPersistent,
  useCategories,
  useCategoryUsage,
  useCrossTabSync,
  usePaymentMethods,
  useTransactions,
} from './data/queries'
import type { Transaction } from './data/types'
import { transactionsToCsv } from './lib/csv'
import { addMonths, monthOf, todayKST, type YearMonth } from './lib/date'
import { summarize, type CategoryMap } from './lib/ledger'

type Panel = 'list' | 'categories'

/** 새 내역이면 tx가 null */
type Editing = { tx: Transaction | null } | null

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
  useCrossTabSync(useQueryClient())

  const currentMonth = monthOf(todayKST())
  const [month, setMonth] = useState<YearMonth>(currentMonth)
  const [panel, setPanel] = useState<Panel>('list')
  const [editing, setEditing] = useState<Editing>(null)

  const categories = useCategories()
  const usage = useCategoryUsage()
  const paymentMethods = usePaymentMethods()
  const current = useTransactions(month)
  const previous = useTransactions(addMonths(month, -1))

  const txs = current.data ?? []
  const totals = summarize(txs, categories.byId)
  const previousTotals =
    previous.data && previous.data.length > 0 ? summarize(previous.data, categories.byId) : null

  return (
    <div className="app">
      <aside className="sidebar">
        <header className="masthead">
          <p className="brand">
            <BrandMark />
            가계부
          </p>
          <MonthNav month={month} currentMonth={currentMonth} onChange={setMonth} />
        </header>
        <MonthSummary totals={totals} previous={previousTotals} />
        {/* 휴대폰에서는 화면 아래에 붙고, PC에서는 합계 바로 아래에 놓인다 */}
        <div className="record-bar">
          <button
            type="button"
            className="primary-button record-button"
            onClick={() => setEditing({ tx: null })}
          >
            <PlusIcon />
            새 내역 기록
          </button>
        </div>
        <div className="sidebar-foot">
          <button
            type="button"
            className="link-button"
            disabled={txs.length === 0}
            onClick={() => downloadCsv(month, txs, categories.byId)}
          >
            <DownloadIcon size={18} />
            이 달 내역 CSV로 받기
          </button>
          {!isPersistent && (
            <p className="notice">
              이 브라우저는 저장을 막아 두어서, 탭을 닫으면 적은 내역이 사라져요.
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
            aria-pressed={panel === 'categories'}
            onClick={() => setPanel('categories')}
          >
            분류별 지출
          </button>
        </div>

        <section className="panel panel-list" data-active={panel === 'list'} aria-labelledby="h-list">
          <h2 id="h-list" className="panel-title">
            내역
          </h2>
          <TransactionList
            transactions={txs}
            categories={categories.byId}
            onSelect={(tx) => setEditing({ tx })}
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
      </main>

      {editing && (
        <EntrySheet
          tx={editing.tx}
          categories={categories.data ?? []}
          usage={usage.data ?? {}}
          paymentMethods={paymentMethods.data ?? []}
          onClose={() => setEditing(null)}
          onSaved={(saved) => setMonth(monthOf(saved.date))}
        />
      )}
    </div>
  )
}
