import { withRo, type Category, type TransactionType } from '@gagyeboo/shared/ledger'

// 기록 화면의 카테고리 칸: 입력한 글자로 칩을 거르고, 저장할 카테고리(있던 것·새 이름)를 정한다

/** 저장할 카테고리. 새 이름(new)이면 저장할 때 먼저 만든다 */
export type CategoryPick =
  | { kind: 'existing'; id: string }
  | { kind: 'new'; name: string }
  | { kind: 'none' }

const SYLLABLE_START = 0xac00
const SYLLABLE_COUNT = 11172
const INITIALS = [...'ㄱㄲㄴㄷㄸㄹㅁㅂㅃㅅㅆㅇㅈㅉㅊㅋㅌㅍㅎ']
const VOWELS = [...'ㅏㅐㅑㅒㅓㅔㅕㅖㅗㅘㅙㅚㅛㅜㅝㅞㅟㅠㅡㅢㅣ']
const FINALS = ['', ...'ㄱㄲㄳㄴㄵㄶㄷㄹㄺㄻㄼㄽㄾㄿㅀㅁㅂㅄㅅㅆㅇㅈㅊㅋㅌㅍㅎ']
/** 겹자모를 치는 순서대로 푼 것(ㅘ → ㅗㅏ, ㄺ → ㄹㄱ) */
const SPLIT: Record<string, string> = {
  ㄲ: 'ㄱㄱ',
  ㄸ: 'ㄷㄷ',
  ㅃ: 'ㅂㅂ',
  ㅆ: 'ㅅㅅ',
  ㅉ: 'ㅈㅈ',
  ㄳ: 'ㄱㅅ',
  ㄵ: 'ㄴㅈ',
  ㄶ: 'ㄴㅎ',
  ㄺ: 'ㄹㄱ',
  ㄻ: 'ㄹㅁ',
  ㄼ: 'ㄹㅂ',
  ㄽ: 'ㄹㅅ',
  ㄾ: 'ㄹㅌ',
  ㄿ: 'ㄹㅍ',
  ㅀ: 'ㄹㅎ',
  ㅄ: 'ㅂㅅ',
  ㅘ: 'ㅗㅏ',
  ㅙ: 'ㅗㅐ',
  ㅚ: 'ㅗㅣ',
  ㅝ: 'ㅜㅓ',
  ㅞ: 'ㅜㅔ',
  ㅟ: 'ㅜㅣ',
  ㅢ: 'ㅡㅣ',
}

/**
 * 찾을 때 견주는 모양: 글자·숫자만 남기고(띄어쓰기·기호 무시) 소문자로, 한글은 치는 순서의 낱자로 푼다.
 * 낱자로 견줘야 '외식'을 치는 중인 '오', '욋', '외시'에도 외식이 남는다
 */
function strokes(text: string): string {
  let out = ''
  for (const char of text.toLowerCase()) {
    if (!/[\p{L}\p{N}]/u.test(char)) continue
    const index = char.charCodeAt(0) - SYLLABLE_START
    const letters =
      index >= 0 && index < SYLLABLE_COUNT
        ? INITIALS[Math.floor(index / 588)] + VOWELS[Math.floor((index % 588) / 28)] + FINALS[index % 28]
        : char
    for (const letter of letters) out += SPLIT[letter] ?? letter
  }
  return out
}

/** 이름에 입력한 글자가 든 카테고리만 순서 그대로 남긴다. 입력이 없으면 모두 */
export function filterCategories<T extends Pick<Category, 'name'>>(choices: readonly T[], text: string): T[] {
  const needle = strokes(text)
  return choices.filter((choice) => strokes(choice.name).includes(needle))
}

/** 서버가 같은 이름을 보는 기준과 같다(장부 코어 nameKey): 앞뒤 공백과 대소문자만 무시 */
const nameKey = (name: string) => name.trim().toLowerCase()

/**
 * 저장할 카테고리를 정한다. choices는 지금 유형의 카테고리다.
 * 입력이 있으면 입력한 이름이 정한다: 같은 이름이 있으면 그것, 없으면 새 이름(이름의 일부만 맞는 것은 쓰지 않는다).
 * 입력이 없으면 누른 칩(chosenId)
 */
export function pickCategory(
  choices: readonly Pick<Category, 'id' | 'name'>[],
  text: string,
  chosenId: string | null,
): CategoryPick {
  const name = text.trim()
  if (name === '') return chosenId === null ? { kind: 'none' } : { kind: 'existing', id: chosenId }
  const same = choices.find((choice) => nameKey(choice.name) === nameKey(name))
  return same ? { kind: 'existing', id: same.id } : { kind: 'new', name }
}

/** 저장하면 새 카테고리가 만들어진다는 안내 */
export function newCategoryNote(type: TransactionType, name: string): string {
  const particle = withRo(name).slice(name.length)
  return `새 ${type === 'expense' ? '지출' : '수입'} 카테고리 '${name}'${particle} 저장돼요`
}
