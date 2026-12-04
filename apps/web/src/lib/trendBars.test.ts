import type { MonthTotals } from '@gagyeboo/shared/ledger'
import { describe, expect, it } from 'vitest'
import { LABEL_GAP, LABEL_LINE, PLOT_HEIGHT, trendColumns } from './trendBars'

// 최근 6개월 막대그래프: 막대 높이와 막대 위 줄인 금액의 자리

const totals = (month: string, expense: number, income: number): MonthTotals => ({
  month,
  income,
  expense,
  excludedExpense: 0,
})

describe('trendColumns', () => {
  it('가장 큰 금액이 그래프 높이를 채우고, 나머지는 그 비율. 금액은 줄여서(55만) 막대 위에', () => {
    const [first, second] = trendColumns(
      [totals('2026-10', 1_750_000, 3_500_000), totals('2026-11', 550_000, 0)],
      '2026-11',
    )
    expect(first).toEqual({
      month: '2026-10',
      name: '10월',
      current: false,
      // 지출 금액은 옆의 더 높은 수입 막대에 걸리지 않게 바깥(왼쪽)으로 비킨다
      expense: { height: PLOT_HEIGHT / 2, text: '175만', labelBottom: PLOT_HEIGHT / 2 + LABEL_GAP, shift: true },
      income: { height: PLOT_HEIGHT, text: '350만', labelBottom: PLOT_HEIGHT + LABEL_GAP, shift: false },
    })
    // 보고 있는 달. 0원은 막대도 금액도 없다
    expect(second).toMatchObject({ name: '11월', current: true, income: null })
    expect(second.expense).toMatchObject({ text: '55만', shift: false })
  })

  it('아주 작은 금액도 보이게 막대는 3px 이상', () => {
    const [column] = trendColumns([totals('2026-11', 1_000, 10_000_000)], '2026-11')
    expect(column.expense).toEqual({ height: 3, text: '1,000', labelBottom: 3 + LABEL_GAP, shift: true })
  })

  it('두 막대의 높이가 비슷해 금액이 겹치면 높은 막대의 금액을 한 줄 위로 올린다', () => {
    const [close, same, apart] = trendColumns(
      [
        totals('2026-09', 1_000_000, 950_000),
        totals('2026-10', 500_000, 500_000),
        totals('2026-11', 1_000_000, 200_000),
      ],
      '2026-11',
    )
    // 수입이 조금 낮다: 수입 금액은 제자리, 지출 금액은 그 위 한 줄. 지출 막대가 수입 금액 옆까지 올라와 수입 금액은 비킨다
    expect(close.income).toMatchObject({ labelBottom: close.income!.height + LABEL_GAP, shift: true })
    expect(close.expense).toMatchObject({ labelBottom: close.income!.labelBottom + LABEL_LINE, shift: false })
    // 같으면 지출(왼쪽) 금액을 올린다. 막대 높이가 같아 비키지 않는다
    expect(same.income).toMatchObject({ labelBottom: same.income!.height + LABEL_GAP, shift: false })
    expect(same.expense).toMatchObject({ labelBottom: same.income!.labelBottom + LABEL_LINE, shift: false })
    // 충분히 떨어져 있으면 둘 다 제자리, 낮은 수입 금액은 바깥(오른쪽)으로 비킨다
    expect(apart.expense).toMatchObject({ labelBottom: apart.expense!.height + LABEL_GAP, shift: false })
    expect(apart.income).toMatchObject({ labelBottom: apart.income!.height + LABEL_GAP, shift: true })
  })

  it('이웃한 두 달의 마주 보는 금액이 같은 줄이면 둘 다 비키지 않는다(비키면 서로 닿는다)', () => {
    const [overspent, next] = trendColumns(
      [
        // 수입 < 지출: 수입 금액이 오른쪽(다음 달 쪽)으로 비키려 한다
        totals('2026-10', 4_000_000, 3_000_000),
        // 지출 < 수입: 지출 금액이 왼쪽(앞 달 쪽)으로 비키려 한다
        totals('2026-11', 3_000_000, 4_000_000),
      ],
      '2026-11',
    )
    expect(overspent.income).toMatchObject({ labelBottom: next.expense!.labelBottom, shift: false })
    expect(next.expense).toMatchObject({ shift: false })
    // 한쪽만 비키려 해도 같은 줄이면 제자리(뒷달 지출은 수입보다 높아 원래 비키지 않는다)
    const [left, right] = trendColumns(
      [totals('2026-10', 4_000_000, 3_000_000), totals('2026-11', 3_000_000, 2_000_000)],
      '2026-11',
    )
    expect(right.expense!.labelBottom).toBe(left.income!.labelBottom)
    expect([left.income?.shift, right.expense?.shift]).toEqual([false, false])
    // 줄이 다르면 둘 다 비킨다
    const [a, b] = trendColumns(
      [totals('2026-10', 4_000_000, 3_000_000), totals('2026-11', 1_000_000, 4_000_000)],
      '2026-11',
    )
    expect([a.income?.shift, b.expense?.shift]).toEqual([true, true])
  })

  it('모든 달이 0이면 막대가 없다', () => {
    expect(trendColumns([totals('2026-11', 0, 0)], '2026-11')).toEqual([
      { month: '2026-11', name: '11월', current: true, expense: null, income: null },
    ])
  })
})
