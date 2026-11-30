import { describe, expect, it } from 'vitest'
import { withRo } from './korean.js'

describe('withRo', () => {
  it('받침이 없거나 ㄹ 받침이면 "로", 그 밖의 받침이면 "으로"', () => {
    expect(withRo('2027년 1월')).toBe('2027년 1월로')
    expect(withRo('2027년')).toBe('2027년으로')
    expect(withRo('바다')).toBe('바다로')
    expect(withRo('서울')).toBe('서울로')
  })
})
