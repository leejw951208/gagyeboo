import {
  dayLabel,
  fixedVariable,
  formatWon,
  monthHabits,
  type CategoryMap,
  type IsoDate,
  type MonthEntry,
  type YearMonth,
} from '@gagyeboo/shared/ledger'
import { CategoryBreakdown } from './CategoryBreakdown'
import { HelpTip } from './HelpTip'
import { MonthTrend, TrendLegend } from './MonthTrend'

interface Props {
  month: YearMonth
  today: IsoDate
  /** 그 달 내역(예정 반복 포함) */
  entries: readonly MonthEntry[]
  categories: CategoryMap
  /** 지금 있는 반복 항목 id. 공용 몫인 그 회차를 고정 지출로 센다(진우·이서 몫 반복·연결만 남은 내역은 변동, isSharedRecurring) */
  ruleIds: ReadonlySet<string>
}

/** 고정 비율. 0%로 보이지만 고정 지출이 있으면 '1% 미만'(분류별 지출 비율과 같게) */
function percent(share: number) {
  const value = Math.round(share * 100)
  return value === 0 && share > 0 ? '1% 미만' : `${value}%`
}

/** 고정·변동 지출: 두 금액과 두 몫을 나눈 막대 하나. 이 달에 남은 공용 몫 예정 반복 지출이 있으면 덧붙인다 */
function FixedVariableSplit({ entries, categories, ruleIds }: Omit<Props, 'month' | 'today'>) {
  const { fixed, variable, plannedFixed } = fixedVariable(entries, ruleIds, categories)
  const total = fixed + variable
  return (
    <div className="split">
      <p className="split-figures">
        <span className="nowrap">
          <span className="split-key" data-kind="fixed" aria-hidden="true" />
          고정비 <span className="amount">{formatWon(fixed)}</span>
        </span>{' '}
        ·{' '}
        <span className="nowrap">
          <span className="split-key" data-kind="variable" aria-hidden="true" />
          변동비 <span className="amount">{formatWon(variable)}</span>
        </span>
      </p>
      {/* 지출이 없으면 나눌 몫이 없어 막대를 두지 않는다 */}
      {total > 0 && (
        <div className="split-row">
          <div className="split-bar" aria-hidden="true">
            {fixed > 0 && <span className="split-part" data-kind="fixed" style={{ flexGrow: fixed }} />}
            {variable > 0 && (
              <span className="split-part" data-kind="variable" style={{ flexGrow: variable }} />
            )}
          </div>
          <span className="split-pct">고정비 비율 {percent(fixed / total)}</span>
        </div>
      )}
      {plannedFixed > 0 && (
        <p className="split-planned">
          예정 고정비 <span className="amount">{formatWon(plannedFixed)}</span>
        </p>
      )}
    </div>
  )
}

/** 살림 습관: 이번 달이면 1일~오늘, 지난달이면 그달 전체. 앞으로의 달은 안내만 */
function Habits({ month, today, entries, categories }: Omit<Props, 'ruleIds'>) {
  const habits = monthHabits(entries, month, today, categories)
  if (!habits) return <p className="stats-empty">아직 오지 않은 달이에요.</p>
  const { topDay } = habits
  return (
    <dl className="habits">
      <div className="habit">
        <dt>돈 안 쓴 날</dt>
        <dd>{habits.noSpendDays}일</dd>
      </div>
      <div className="habit">
        <dt>하루 평균 지출</dt>
        <dd className="amount">{formatWon(habits.dailyAverage)}</dd>
      </div>
      <div className="habit">
        <dt>가장 많이 쓴 날</dt>
        <dd>
          {topDay ? (
            <>
              <span className="nowrap">{dayLabel(topDay.date)}</span> ·{' '}
              <span className="amount">{formatWon(topDay.amount)}</span>
            </>
          ) : (
            '없음'
          )}
        </dd>
      </div>
      <div className="habit">
        <dt>기록 횟수</dt>
        <dd>{habits.recordCount}건</dd>
      </div>
    </dl>
  )
}

/**
 * 통계 탭: 위에서부터 분류별 지출 · 최근 6개월 · 고정·변동 지출 · 살림 습관. 모두 보고 있는 달 기준이다.
 * 넓은 화면 오른쪽 열에서 스크롤 없이 네 블록이 다 보이게 짧게 쌓는다(분류별 지출은 접어 둠)
 * 세는 지출은 월 요약과 같다(합계 제외 분류·예정·휴지통 제외)
 */
export function StatsPanel({ month, today, entries, categories, ruleIds }: Props) {
  // 예정(날짜가 오기 전의 반복 회차)은 분류별 지출에서 뺀다
  const recorded = entries.filter((e) => !e.planned)
  return (
    <div className="stats">
      <section className="stats-block" aria-labelledby="h-stats-categories">
        <h3 id="h-stats-categories" className="stats-title">
          카테고리별 지출
        </h3>
        <CategoryBreakdown month={month} transactions={recorded} categories={categories} />
      </section>
      <section className="stats-block" aria-labelledby="h-stats-trend">
        <div className="stats-head">
          <h3 id="h-stats-trend" className="stats-title">
            최근 6개월
          </h3>
          <TrendLegend />
        </div>
        <MonthTrend month={month} today={today} />
      </section>
      <section className="stats-block" aria-labelledby="h-stats-split">
        <div className="stats-title-row">
          <h3 id="h-stats-split" className="stats-title">
            고정비·변동비
          </h3>
          <HelpTip label="고정비·변동비 설명">
            공용 몫 자동 기록 지출이 고정비, 그 밖의 지출이 변동비예요. 진우·이서 몫 자동 기록 지출은 변동비이고, 합계에 넣지 않는
            지출은 세지 않아요.
          </HelpTip>
        </div>
        <FixedVariableSplit entries={entries} categories={categories} ruleIds={ruleIds} />
      </section>
      <section className="stats-block" aria-labelledby="h-stats-habits">
        <h3 id="h-stats-habits" className="stats-title">
          살림 습관
        </h3>
        <Habits month={month} today={today} entries={entries} categories={categories} />
      </section>
    </div>
  )
}
