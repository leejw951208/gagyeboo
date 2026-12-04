import { shortWon, type MonthTotals, type YearMonth } from '@gagyeboo/shared/ledger'

// 통계 탭 '최근 6개월' 막대그래프의 자리 계산(px).
// 달마다 지출·수입 막대를 나란히 두고, 막대 위에 줄인 금액(55만)을 적는다.
// 금액 글자(약 30px)가 막대(16px)보다 넓어서, 넓은 화면의 좁은 오른쪽 열(달 한 칸 약 54px)에서도 겹치지 않게 자리를 정한다
// - 한 달의 두 금액이 같은 줄에 걸치면 높은 막대의 금액을 한 줄 위로 올린다
// - 낮은 막대의 금액은 옆의 높은 막대에 걸리므로 바깥으로 조금 비킨다(shift, 거리는 styles.css의 .trend-value)
// - 이웃한 두 달의 마주 보는 금액(앞 달 수입·뒷달 지출)이 같은 줄이면 비키면 서로 닿으므로 둘 다 제자리에 둔다
//   (그 금액은 옆 막대 끝에 조금 걸치지만, 막대 위에 그리고 글자 둘레를 바탕색으로 둘러 읽힌다)

/** 가장 큰 금액의 막대 높이 */
export const PLOT_HEIGHT = 112
/** 금액 글자 한 줄의 높이 */
export const LABEL_LINE = 14
/** 막대 끝과 금액 사이 */
export const LABEL_GAP = 4
/** 막대와 금액이 들어가는 칸의 높이: 가장 높은 막대 위로 금액 두 줄까지 */
export const CHART_HEIGHT = PLOT_HEIGHT + LABEL_GAP + LABEL_LINE * 2
/** 0원이 아닌 막대의 가장 낮은 높이(아주 작은 금액도 보이게) */
const MIN_BAR = 3

export interface TrendBar {
  height: number
  /** 막대 위에 적는 줄인 금액 */
  text: string
  /** 금액 글자 아래쪽이 바닥선에서 떨어진 거리 */
  labelBottom: number
  /** 금액을 바깥으로 비킬지(지출은 왼쪽, 수입은 오른쪽) */
  shift: boolean
}

export interface TrendColumn {
  month: YearMonth
  /** '11월' */
  name: string
  /** 보고 있는 달(진하게) */
  current: boolean
  /** 0원이면 막대도 금액도 없다(null) */
  expense: TrendBar | null
  income: TrendBar | null
}

/** 두 금액이 같은 줄에 걸치는지 */
const sameRow = (a: TrendBar, b: TrendBar) => Math.abs(a.labelBottom - b.labelBottom) < LABEL_LINE

export function trendColumns(months: readonly MonthTotals[], current: YearMonth): TrendColumn[] {
  const max = Math.max(0, ...months.flatMap((m) => [m.expense, m.income]))
  const bar = (amount: number): TrendBar | null => {
    if (amount <= 0) return null
    const height = Math.max(MIN_BAR, Math.round((amount / max) * PLOT_HEIGHT))
    return { height, text: shortWon(amount), labelBottom: height + LABEL_GAP, shift: false }
  }
  const columns = months.map((m): TrendColumn => {
    const expense = bar(m.expense)
    const income = bar(m.income)
    if (expense && income) {
      // 같은 높이면 지출(왼쪽)을 높은 쪽으로 본다
      const [low, high] = expense.height >= income.height ? [income, expense] : [expense, income]
      if (sameRow(low, high)) high.labelBottom = low.labelBottom + LABEL_LINE
      // 높은 막대가 낮은 막대의 금액 옆까지 올라와 있으면 낮은 쪽 금액을 비킨다
      low.shift = high.height > low.labelBottom
    }
    return { month: m.month, name: `${Number(m.month.slice(5))}월`, current: m.month === current, expense, income }
  })
  for (let i = 1; i < columns.length; i++) {
    const before = columns[i - 1].income
    const after = columns[i].expense
    if (before && after && sameRow(before, after)) before.shift = after.shift = false
  }
  return columns
}
