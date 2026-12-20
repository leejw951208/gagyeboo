import { averageExpense, formatWon, monthLabel, type IsoDate, type YearMonth } from '@gagyeboo/shared/ledger'
import { useMonthTotals } from '../data/queries'
import { CHART_HEIGHT, trendColumns, type TrendBar } from '../lib/trendBars'

interface Props {
  /** 보고 있는 달. 그래프의 마지막 달이다 */
  month: YearMonth
  today: IsoDate
}

function Bar({ bar, kind }: { bar: TrendBar | null; kind: 'expense' | 'income' }) {
  return (
    <span className="trend-slot" data-kind={kind}>
      {bar && (
        <>
          <span className="trend-bar" style={{ height: bar.height }} />
          <span className="trend-value" data-shift={bar.shift} style={{ bottom: bar.labelBottom }}>
            {bar.text}
          </span>
        </>
      )}
    </span>
  )
}

/** 지출(빨강)·수입(파랑) 범례. 통계 탭이 '최근 6개월' 제목 줄 오른쪽에 둔다 */
export function TrendLegend() {
  return (
    <div className="trend-legend" aria-hidden="true">
      <span className="trend-key" data-kind="expense">
        지출
      </span>
      <span className="trend-key" data-kind="income">
        수입
      </span>
    </div>
  )
}

/**
 * 최근 6개월: 보고 있는 달과 그 앞 5개월의 지출(빨강)·수입(파랑) 막대. 보고 있는 달은 진하게, 나머지는 옅게.
 * 그래프는 화면 낭독기에 숨기고 같은 값을 표로 읽어 준다
 */
export function MonthTrend({ month, today }: Props) {
  const query = useMonthTotals(month, today)
  const months = query.data

  if (!months) {
    return query.error ? (
      <p className="notice" role="alert">
        {query.error.message}
      </p>
    ) : null
  }
  if (months.every((m) => m.income === 0 && m.expense === 0)) {
    return <p className="stats-empty">최근 6개월 기록이 없어요.</p>
  }

  return (
    // 달을 바꾸는 동안에는 앞 그래프를 흐리게 둔다
    <div className="trend" data-stale={query.isPlaceholderData}>
      <div className="trend-chart" aria-hidden="true">
        {trendColumns(months, month).map((column) => (
          <div key={column.month} className="trend-month" data-current={column.current}>
            <div className="trend-plot" style={{ height: CHART_HEIGHT }}>
              <Bar bar={column.expense} kind="expense" />
              <Bar bar={column.income} kind="income" />
            </div>
            <span className="trend-name">{column.name}</span>
          </div>
        ))}
      </div>
      <table className="sr-only">
        <caption>최근 6개월 수입·지출</caption>
        <thead>
          <tr>
            <th scope="col">월</th>
            <th scope="col">수입</th>
            <th scope="col">지출</th>
          </tr>
        </thead>
        <tbody>
          {months.map((m) => (
            <tr key={m.month}>
              <th scope="row">{monthLabel(m.month)}</th>
              <td>{formatWon(m.income)}</td>
              <td>{formatWon(m.expense)}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <p className="trend-average">
        6개월 평균 지출 <span className="amount">{formatWon(averageExpense(months))}</span>
      </p>
    </div>
  )
}
