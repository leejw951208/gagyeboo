import type { CategoryColor } from './categoryStyle.js'
import type { IsoDate, YearMonth } from './date.js'
import type { AllocationLineKey, Owner } from './owner.js'

// docs/features.md 5장 데이터 모델 초안을 따른다.
// 화면과 서버가 함께 쓰는 장부 모양이다. API 응답도 이 모양으로 준다.

export type TransactionType = 'income' | 'expense'

/** 반복 주기. 매주는 두지 않는다 (docs/features.md 3장) */
export type Frequency = 'monthly' | 'yearly'

export interface Category {
  id: string
  type: TransactionType
  name: string
  sortOrder: number
  /** 켜져 있으면 기록은 남지만 지출 합계에서 빠진다 (저축, 카드대금 등) */
  excludeFromTotal: boolean
  /** 고른 표시 글자(이름의 한 글자). null이면 기본 글자(categoryStyle) */
  icon: string | null
  /** 고른 색 키. null이면 기본 모양(categoryStyle) */
  color: CategoryColor | null
  /** 매달 같은 월 한도(원, 1 이상 정수). 지출 분류만 둘 수 있고 null이면 한도 없음(categoryLimit) */
  monthlyLimit: number | null
}

/** 새 분류. 수입 분류의 excludeFromTotal은 항상 false로 저장된다. 아이콘·색은 기본 모양(null), 한도는 없음(null)으로 시작한다 */
export interface NewCategoryInput {
  type: TransactionType
  name: string
  excludeFromTotal?: boolean
}

/** 분류를 지우기 전에 보여 줄, 그 분류를 쓰는 데이터 수 */
export interface CategoryReferences {
  /** 살아 있는 내역 수(휴지통 제외) */
  transactions: number
  /** 이력 어디에든 그 분류를 쓰는 반복 항목 수 */
  rules: number
}

/** 사람을 완전히 지우기 전에 보여 줄, 그 사람 몫의 데이터 수 */
export interface PersonReferences {
  /** 살아 있는 내역 수 */
  transactions: number
  /** 휴지통에 있는 내역 수 */
  trashed: number
  /** 이력 어디에든 그 사람 몫이 있는 반복 항목 수 */
  rules: number
}

/** 분류에서 고칠 수 있는 것. 유형과 순서는 바꾸지 않는다. 아이콘·색은 null로 기본 모양으로 되돌리고, 한도는 null로 지운다 */
export type CategoryPatch = Partial<
  Pick<Category, 'name' | 'excludeFromTotal' | 'icon' | 'color' | 'monthlyLimit'>
>

/** 누구 몫을 나눌 때 고르는 사람. 목록에서 빼거나(기록은 그대로), 기록을 다른 몫으로 옮기고 완전히 지운다 */
export interface Person {
  id: string
  name: string
  sortOrder: number
  /** 목록에서 뺀 달. null이면 쓰는 중. 뺀 사람은 새 내역에서 고를 수 없고, 예산에는 이 달까지만 줄이 있다 */
  hiddenMonth: YearMonth | null
}

/** 사람에서 고칠 수 있는 것. hidden은 목록에서 빼기(true)·다시 추가(false) */
export interface PersonPatch {
  name?: string
  hidden?: boolean
}

export interface TransactionInput {
  type: TransactionType
  /** 원 단위 양의 정수 */
  amount: number
  date: IsoDate
  categoryId: string
  /** 결제수단 라벨. 잔액은 관리하지 않는다 */
  paymentMethod: string | null
  memo: string | null
  /**
   * 가맹점(문자 붙여넣기 인식에서 찾은 것). 새로 만들 때 빠지면 null,
   * 고칠 때 빠지면 그대로 두고(가맹점 칸이 없는 화면) null이면 지운다. 반복 항목 내용에는 들어가지 않는다
   */
  merchant?: string | null
  /**
   * 누구 몫(공용 또는 사람 id, owner.ts). 새로 만들 때 빠지면 공용,
   * 고칠 때 빠지면 그대로 둔다(몫 칸이 없는 예전 화면). 반복 항목 내용에도 들어간다
   */
  owner?: Owner
  /**
   * 이 지출만 지출 합계에서 뺀다(분류의 합계 제외와 따로, ledger.ts isExcluded). 새로 만들 때 빠지면 false,
   * 고칠 때 빠지면 그대로 둔다(칸이 없는 예전 화면). 수입은 늘 false로 저장된다. 반복 항목 내용에도 들어간다
   */
  excludeFromTotal?: boolean
}

export interface Transaction extends TransactionInput {
  /** 가맹점. 없으면 null(직접 적은 내역, 반복 회차, 옛 기록) */
  merchant: string | null
  /** 누구 몫. 이미 있던 내역·옛 기록은 공용 */
  owner: Owner
  /** 이 지출만 합계 제외. 이미 있던 내역·옛 기록은 false */
  excludeFromTotal: boolean
  id: string
  /** 반복 항목에서 만들어졌으면 그 반복 항목 id */
  recurringRuleId: string | null
  /** 몇 번째 회차인지를 그 회차의 원래 날짜로 적는다. '이 내역만'으로 날짜를 옮겨도 그대로다 */
  occurrenceDate: IsoDate | null
  createdAt: string
  updatedAt: string
  /** 휴지통. 값이 있으면 목록과 합계에서 빠진다 */
  deletedAt: string | null
}

/**
 * 붙여넣기 초안 하나를 서버 장부에 맞춰 볼 때 보내는 해석 결과. 문자 원문은 보내지 않는다(CLAUDE.md).
 * cancel이면 취소 문자다
 */
export interface DraftQuery {
  type: TransactionType
  /** 원 단위 양의 정수 */
  amount: number
  date: IsoDate
  merchant: string | null
  cancel: boolean
}

/**
 * 취소 문자의 원래 내역과 제안. 금액이 같으면 휴지통으로(trash),
 * 원래 금액이 더 크면 취소한 만큼 줄이기(reduce, 부분 취소. newAmount는 줄인 뒤 금액)
 */
export type CancelOriginal =
  | { action: 'trash'; transaction: Transaction }
  | { action: 'reduce'; transaction: Transaction; newAmount: number }

/** 초안 하나를 맞춰 본 결과(lookupDrafts) */
export interface DraftLookup {
  /** 같은 가맹점·유형의 가장 최근 내역의 분류. 가맹점이 없거나 처음 보는 가맹점이면 null */
  suggestedCategoryId: string | null
  /** 같은 날짜·금액·유형·가맹점의 살아 있는 내역(취소 문자면 늘 빈 목록) */
  duplicates: Transaction[]
  /** 취소 문자의 원래 내역. 취소 문자가 아니거나 못 찾으면 null */
  original: CancelOriginal | null
}

/** 붙여넣기 초안을 한 번에 저장(applyDrafts): 새 내역 만들기, 원래 내역 휴지통, 원래 내역 금액 줄이기 */
export interface DraftsApply {
  create: TransactionInput[]
  /** 휴지통으로 보낼 내역 id(이미 휴지통이면 그대로) */
  trash: string[]
  /** 금액을 newAmount로 줄일 내역 */
  reduce: { id: string; newAmount: number }[]
}

/** 반복 회차의 내용(날짜 제외). 가맹점은 반복 항목 내용에 두지 않는다 */
export type RuleContent = Omit<TransactionInput, 'date' | 'merchant'>

/** from 날짜의 회차부터 쓰는 내용. '이후 내역도 모두 바꾸기'를 하면 하나씩 늘어난다 */
export interface RuleValues extends RuleContent {
  from: IsoDate
  /** 이 내용으로 만드는 회차의 몫. 이미 있던 반복은 공용 */
  owner: Owner
  /** 이 내용으로 만드는 회차의 지출 1건 합계 제외. 이미 있던 반복은 false */
  excludeFromTotal: boolean
}

export interface RecurringRule {
  id: string
  /** 만든 뒤에는 바꾸지 않는다 */
  frequency: Frequency
  /** 첫 회차이자 기준. 만든 뒤에는 바꾸지 않는다 */
  anchorDate: IsoDate
  /** 이 달까지의 회차만 있다. 매년은 '종료 연도-기준 월'. null이면 계속 */
  endMonth: YearMonth | null
  /** 매월 말일 반복(매월만). 켜져 있으면 anchorDate는 그달 말일이고 회차는 매달 말일이다. 만든 뒤에는 바꾸지 않는다 */
  monthEnd: boolean
  /** 고정비로 세기. 켠 반복의 공용 몫 지출만 고정비다(isFixedCost). 바꾸면 지난 회차에도 적용된다 */
  fixedCost: boolean
  /** from 오름차순. 첫 원소의 from은 anchorDate */
  values: RuleValues[]
  /** 휴지통 비우기로 내역을 실제로 지운 회차. 휴지통 회차처럼 다시 만들지 않는다 */
  skippedDates: IsoDate[]
  createdAt: string
  updatedAt: string
}

/** 기록 화면에서 반복을 켜고 저장할 때. 첫 회차 날짜는 transaction.date */
export interface NewRecurringInput {
  frequency: Frequency
  /** 매월 말일 반복. 빠지면 false(고른 날짜의 '일'에 기록) */
  monthEnd?: boolean
  /** 고정비로 세기. 빠지면 false */
  fixedCost?: boolean
  endMonth: YearMonth | null
  transaction: TransactionInput
}

/** 월 목록에 보이는 내역. planned면 날짜가 오늘보다 뒤인 내역(반복 회차·직접 적은 것)이라 합계에서 뺀다 */
export interface MonthEntry extends Transaction {
  planned: boolean
}

/**
 * 한 달의 수입·지출 합계(통계 탭의 최근 6개월). 월 요약(summarize)과 같은 규칙이다:
 * 지출은 합계 제외 분류를 뺀 것, 합계 제외 지출은 따로. 저장된 내역만 세고 예정·휴지통은 세지 않는다
 */
export interface MonthTotals {
  month: YearMonth
  income: number
  expense: number
  excludedExpense: number
}

/** 모든 달 검색 결과. items는 거래일이 늦은 순서로 최대 200건(SEARCH_LIMIT), total은 맞는 내역 전체 수 */
export interface SearchResult {
  items: MonthEntry[]
  total: number
}

/**
 * 분배 한 줄. 한 달 분배는 공용·사람마다 한 줄·고정·저축·투자 줄이다(allocationLineKeys).
 * 공용·사람 줄은 그 몫의 지출을, 고정 줄은 고정비로 표시한 공용 몫 반복 지출을, 저축·투자 줄은 합계 제외 분류의 지출을 센다
 * (lineForEntry)
 */
export interface AllocationLine {
  line: AllocationLineKey
  /** 한 달 계획 금액(원). 0 이상 */
  amount: number
  /** 분배 칸에 하루에 써도 되는 금액을 보일지. 공용·사람 줄에만 있고 고정·저축·투자 줄에는 없다 */
  daily?: boolean
}

/** 그 달부터 적용되는 분배 한 벌(allocationLineKeys 순서). 바꾸기 전까지 다음 달에도 이어진다 */
export interface Allocation {
  from: YearMonth
  lines: AllocationLine[]
}

/**
 * 예전 분배 항목(분류를 묶던 모양). 이미 저장된 분배·옛 기록 가져오기·옛 브라우저 장부에만 남아 있고,
 * 읽을 때 readAllocationLines로 줄 모양으로 바꾼다. 새로 저장하지 않는다.
 * daily가 없으면 이름이 생활비인 항목만 켜진 것으로 봤고, owner(진우·이서)가 있으면 그 사람 몫 지출을 셌다
 */
export interface LegacyAllocationGroup {
  id: string
  name: string
  amount: number
  categoryIds: string[]
  daily?: boolean
  owner?: Owner
}

/** 어떤 달의 분배. started는 분배를 한 번이라도 시작했는지 */
export interface MonthAllocation {
  allocation: Allocation | null
  started: boolean
}

/** 반복 회차를 지우기 전에 보여 줄 안내 */
export interface DeletePreview {
  /** 첫 회차면 반복 항목까지 통째로 없어진다 */
  first: boolean
  /** 지운 뒤의 종료 달. 첫 회차면 null */
  endMonth: YearMonth | null
  /** 함께 휴지통으로 가는, 이미 기록된 내역 수 */
  recordedCount: number
}

/** 옛 기록 가져오기(importState)로 넣은 개수. 내역은 휴지통에 있던 것도 센다 */
export interface ImportCounts {
  categories: number
  transactions: number
  recurringRules: number
  allocations: number
}

/**
 * 장부 하나 전체. 장부 코어가 저장소에서 읽어 고친 뒤 통째로 넘기는 단위다.
 * version은 올리지 않고 필드만 더한다. 올리면 서비스 워커에 남은 예전 화면이
 * 새 데이터를 깨진 것으로 보고 빈 장부로 시작하기 때문이다(화면 localStorage 저장소).
 */
export interface LedgerState {
  version: 1
  categories: Category[]
  /** 사람 목록(뺀 사람 포함). 옛 브라우저 장부에는 없어 비어 있다 */
  people: Person[]
  transactions: Transaction[]
  recurringRules: RecurringRule[]
  /** 그 달부터 적용되는 분배. from 오름차순, 이번 달보다 뒤는 두지 않는다 */
  allocations: Allocation[]
}
