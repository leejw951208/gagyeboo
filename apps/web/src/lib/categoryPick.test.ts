import { describe, expect, it } from 'vitest'
import { filterCategories, newCategoryNote, pickCategory } from './categoryPick'

const choices = [
  { id: 'c-1', name: '외식' },
  { id: 'c-2', name: '카페/간식' },
  { id: 'c-3', name: '식재료' },
  { id: 'c-4', name: '문화·여가' },
  { id: 'c-5', name: 'OTT 구독' },
]
const names = (text: string) => filterCategories(choices, text).map((c) => c.name)

describe('filterCategories', () => {
  it('입력이 없으면(공백만 포함) 모두 남긴다', () => {
    expect(names('')).toEqual(['외식', '카페/간식', '식재료', '문화·여가', 'OTT 구독'])
    expect(names('  ')).toEqual(['외식', '카페/간식', '식재료', '문화·여가', 'OTT 구독'])
  })

  it('이름에 입력한 글자가 든 카테고리만 순서 그대로 남긴다', () => {
    expect(names('식')).toEqual(['외식', '카페/간식', '식재료'])
    expect(names('여행')).toEqual([])
  })

  it.each(['오', '외', '욋', '외시', '외식'])("'외식'을 치는 중인 '%s'에도 외식이 남는다", (typing) => {
    expect(names(typing)).toEqual(['외식'])
  })

  it('첫 자음만 쳤을 때는 그 자음이 든 카테고리가 남는다', () => {
    expect(names('ㅇ')).toEqual(['외식', '문화·여가'])
  })

  it('받침이 다음 글자로 넘어가기 전(식잴)과 겹모음을 치는 중(호)에도 남는다', () => {
    expect(names('식잴')).toEqual(['식재료'])
    expect(names('호')).toEqual(['문화·여가'])
  })

  it('띄어쓰기·기호·대소문자는 무시하고 찾는다', () => {
    expect(names('문화여가')).toEqual(['문화·여가'])
    expect(names('카페 간식')).toEqual(['카페/간식'])
    expect(names('ott구')).toEqual(['OTT 구독'])
  })
})

describe('pickCategory', () => {
  it('입력이 없으면 누른 칩을 쓴다', () => {
    expect(pickCategory(choices, '', 'c-1')).toEqual({ kind: 'existing', id: 'c-1' })
    expect(pickCategory(choices, '   ', 'c-1')).toEqual({ kind: 'existing', id: 'c-1' })
  })

  it('입력도 없고 누른 칩도 없으면 고른 것이 없다', () => {
    expect(pickCategory(choices, '', null)).toEqual({ kind: 'none' })
  })

  it('같은 이름이 있으면 누른 칩보다 입력한 이름의 카테고리를 쓴다', () => {
    expect(pickCategory(choices, '외식', 'c-3')).toEqual({ kind: 'existing', id: 'c-1' })
  })

  it('같은 이름은 앞뒤 공백과 대소문자만 무시하고 견준다', () => {
    expect(pickCategory(choices, ' ott 구독 ', null)).toEqual({ kind: 'existing', id: 'c-5' })
    expect(pickCategory(choices, '문화여가', null)).toEqual({ kind: 'new', name: '문화여가' })
  })

  it('이름의 일부만 맞으면 누른 칩이 있어도 새 카테고리다', () => {
    expect(pickCategory(choices, '카페', 'c-2')).toEqual({ kind: 'new', name: '카페' })
  })

  it('새 이름은 앞뒤 공백을 뺀다', () => {
    expect(pickCategory(choices, '  데이트  ', null)).toEqual({ kind: 'new', name: '데이트' })
  })
})

describe('newCategoryNote', () => {
  it('유형과 이름을 알리고, 받침에 맞춰 로/으로를 붙인다', () => {
    expect(newCategoryNote('expense', '카페')).toBe("새 지출 카테고리 '카페'로 저장돼요")
    expect(newCategoryNote('income', '용돈')).toBe("새 수입 카테고리 '용돈'으로 저장돼요")
    expect(newCategoryNote('expense', '쌀')).toBe("새 지출 카테고리 '쌀'로 저장돼요")
  })
})
