import {
  SEARCH_LIMIT,
  SEARCH_QUERY_MAX,
  type CategoryMap,
  type IsoDate,
  type MonthEntry,
} from '@gagyeboo/shared/ledger'
import { useEffect, useId, useRef, useState } from 'react'
import { useSearchEntries } from '../data/queries'
import { groupByMonth, monthHeading } from '../lib/searchGroups'
import { TransactionRow } from './TransactionRow'

interface Props {
  categories: CategoryMap
  /** 지금 있는 반복 항목 id(줄의 '자동' 표시) */
  ruleIds: ReadonlySet<string>
  today: IsoDate
  /** 결과 줄을 누르면 기록 시트로 고친다. 검색 시트는 그 아래에 열어 둔다 */
  onSelect: (entry: MonthEntry) => void
  onClose: () => void
}

/** 입력을 멈추고 이만큼 지나면 검색한다 */
const DEBOUNCE_MS = 300

/**
 * 모든 달 검색: 가맹점·메모·분류·결제수단 이름, 숫자면 금액으로 찾는다(서버 GET /api/transactions/search).
 * 결과는 달별로 묶어 '2026년 11월 · 3건 · 지출 120,000원'처럼 보이고, 줄 모양은 내역 목록과 같다(날짜를 함께 보인다)
 */
export function SearchSheet({ categories, ruleIds, today, onSelect, onClose }: Props) {
  const dialogRef = useRef<HTMLDialogElement>(null)
  const inputRef = useRef<HTMLInputElement>(null)
  const ids = useId()
  const [text, setText] = useState('')
  // 실제로 찾는 검색어(다듬은 것). 입력을 멈추고 잠깐 뒤에 바뀐다
  const [query, setQuery] = useState('')
  const search = useSearchEntries(query, today)

  useEffect(() => {
    const dialog = dialogRef.current
    if (dialog && !dialog.open) dialog.showModal()
    // 모달은 첫 버튼(닫기)에 초점을 두므로 검색 칸으로 옮긴다
    inputRef.current?.focus()
  }, [])

  useEffect(() => {
    const trimmed = text.trim()
    // 지우면 바로 비운다
    if (trimmed === '') {
      setQuery('')
      return
    }
    const timer = window.setTimeout(() => setQuery(trimmed), DEBOUNCE_MS)
    return () => window.clearTimeout(timer)
  }, [text])

  const close = () => dialogRef.current?.close()
  // 검색어를 지웠으면 앞 결과를 보이지 않는다(placeholderData로 남아 있을 수 있다)
  const result = query === '' ? undefined : search.data
  const groups = result ? groupByMonth(result.items, categories) : []

  return (
    <dialog
      ref={dialogRef}
      className="sheet search-sheet"
      aria-labelledby={`${ids}-title`}
      onClose={onClose}
      onClick={(event) => {
        if (event.target === dialogRef.current) close()
      }}
    >
      <div className="sheet-body search-body">
        <div className="search-top">
          <header className="sheet-head">
            <h2 id={`${ids}-title`}>검색</h2>
            <button type="button" className="text-button" onClick={close}>
              닫기
            </button>
          </header>
          <form
            role="search"
            onSubmit={(event) => {
              // 엔터는 기다리지 않고 바로 찾는다
              event.preventDefault()
              setQuery(text.trim())
            }}
          >
            <input
              ref={inputRef}
              type="search"
              className="search-input"
              aria-label="검색어"
              placeholder="가맹점, 메모, 카테고리, 결제수단, 금액"
              enterKeyHint="search"
              autoComplete="off"
              maxLength={SEARCH_QUERY_MAX}
              value={text}
              onChange={(event) => setText(event.target.value)}
            />
          </form>
        </div>

        {result && (
          <div className="search-results" data-stale={search.isPlaceholderData}>
            {result.total === 0 ? (
              <p className="search-empty" role="status">
                찾는 내역이 없어요.
              </p>
            ) : (
              <>
                {result.total > SEARCH_LIMIT && (
                  <p className="search-more">
                    {SEARCH_LIMIT}건까지만 보여요. 검색어를 더 자세히 적어 보세요.
                  </p>
                )}
                <ol className="search-months">
                  {groups.map((group) => (
                    <li key={group.month}>
                      <h3 className="search-month">{monthHeading(group)}</h3>
                      <ul className="rows">
                        {group.items.map((entry) => (
                          <TransactionRow
                            key={entry.id}
                            entry={entry}
                            categories={categories}
                            ruleIds={ruleIds}
                            onSelect={onSelect}
                            showDate
                          />
                        ))}
                      </ul>
                    </li>
                  ))}
                </ol>
              </>
            )}
          </div>
        )}

        <p className="form-error" role="alert">
          {query === '' ? null : search.error?.message}
        </p>
      </div>
    </dialog>
  )
}
