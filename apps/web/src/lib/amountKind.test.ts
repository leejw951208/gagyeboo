import { freshLedgerState, type Transaction } from '@gagyeboo/shared/ledger'
import { describe, expect, it } from 'vitest'
import { localCategoryId } from '../data/localLedger'
import { amountKind } from './amountKind'

const state = freshLedgerState(localCategoryId)
const categories = new Map(state.categories.map((c) => [c.id, c]))
const byName = (name: string) => state.categories.find((c) => c.name === name)!.id

const tx = (type: Transaction['type'], categoryId: string, excludeFromTotal = false) => ({
  type,
  categoryId,
  excludeFromTotal,
})

describe('amountKind', () => {
  it('수입은 income', () => {
    expect(amountKind(tx('income', byName('급여')), categories)).toBe('income')
  })

  it('합계에 드는 지출은 expense', () => {
    expect(amountKind(tx('expense', byName('식비')), categories)).toBe('expense')
  })

  it('합계 제외 분류(저축 등)의 지출은 excluded', () => {
    expect(amountKind(tx('expense', byName('저축')), categories)).toBe('excluded')
  })

  it('지출 1건 합계 제외면 보통 분류여도 excluded', () => {
    expect(amountKind(tx('expense', byName('식비'), true), categories)).toBe('excluded')
  })
})
