# 반복 지출·수입 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 매월·매년 반복 항목을 기록 화면에서 등록하고, 지난 회차는 앱을 열 때 저장하고 앞으로의 회차는 '예정'으로 보여 준다. 반복 내역은 '이 내역만'·'이후 모두'로 고치고, 지우면 그 회차부터 끝낸다. 반복 항목 화면에서 목록·고정 합계·설정 변경·끝내기를 한다.

**Architecture:** 회차 계산은 화면과 무관한 순수 함수(`lib/recurring.ts`)로 둔다. 저장소(`localLedger.ts`)는 반복 항목 저장, 채우기, 월 내역(저장된 것 + 계산한 예정) 조회, 회차 단위 고치기·삭제를 맡는다. 화면은 `planned` 표시가 달린 `MonthEntry`를 받아 예정을 합계에서 뺀다. 저장 형식은 version 1을 유지하고 필드만 더한다.

**Tech Stack:** React 19, TanStack Query 5, Vitest, oxlint, pnpm, agent-browser

**Spec:** `docs/superpowers/specs/2026-11-29-recurring-design.md`

## Global Constraints

- 주기는 `'monthly' | 'yearly'` 두 가지뿐이다. 일시 중지, 끝난 반복 다시 살리기, 매주, 횟수 종료, '확인 필요'는 만들지 않는다.
- 금액은 원 단위 양의 정수, 날짜는 한국 시간 `YYYY-MM-DD`이고 오늘은 `todayKST()`로 정한다. 저장소 함수는 `today`를 인자로 받아 테스트에서 주입한다.
- `LedgerState.version`은 `1` 그대로다. 새 필드(`recurringRules`, `Transaction.recurringRuleId`, `Transaction.occurrenceDate`)가 없는 예전 데이터는 읽을 때 `[]`/`null`로 채운다.
- 같은 (`recurringRuleId`, `occurrenceDate`) 내역은 지운 것을 포함해 하나만 있다.
- '예정' = `recurringRuleId !== null && date > today`. 예정은 월 합계·일별 합계·분류별 지출·지난달 대비·CSV에서 뺀다.
- 화면 문구는 스펙 5장의 문구를 그대로 쓴다. 문서·주석은 한국어, 커밋은 `feat:` 등 접두어 + 한국어.
- 화면을 바꾼 태스크는 `agent-browser`로 390·1440 폭에서 확인한다(세션: `agent-browser session id --scope worktree --prefix task`). 개발 서버는 `pnpm dev`를 백그라운드로 켠다.
- 확인 명령: 저장소 루트에서 `pnpm test`, `pnpm lint`, `pnpm build`.

## Review Focus

1. 회차 날짜가 **오늘인** 경우는 예정이 아니라 저장된 내역이다(`date <= today`). 자정을 넘겨 앱이 다시 보이면 어제의 예정이 실제 내역이 된다. → Task 4 Step 5
2. '계속' 항목에서 먼 미래 달(예: 2035년)을 봐도 예정이 계산되고 저장 공간은 늘지 않는다. → Task 2 테스트
3. 탭 두 개에서 동시에 채우기를 해도 회차가 두 번 생기지 않는다(저장 직전 다시 읽어 확인). → Task 2 테스트(같은 저장소에 인스턴스 두 개)
4. 반복을 만든 뒤 분류를 숨겨도 예정·저장 회차가 그 분류 이름으로 보이고, 고치기 화면에서 그 분류 칩이 선택된 채 보인다. → Task 6 Step 4
5. '이 내역만'으로 날짜를 다른 달로 옮긴 회차가 원래 달에 예정으로 다시 생기지 않는다. → Task 2·3 테스트

---

### Task 0: 브랜치 준비

- [ ] **Step 1:** `git switch -c feat/recurring` (main에서)
- [ ] **Step 2: 스펙·계획 커밋**

```bash
git add docs/superpowers/specs/2026-11-29-recurring-design.md docs/superpowers/plans/2026-11-29-recurring.md
git commit -m "docs: 반복 지출·수입 설계와 계획 추가"
```

---

### Task 1: 회차 계산 함수

**Files:**
- Modify: `apps/web/src/data/types.ts` (`Frequency`만 먼저)
- Modify: `apps/web/src/lib/date.ts`
- Create: `apps/web/src/lib/recurring.ts`
- Test: `apps/web/src/lib/recurring.test.ts`

**Interfaces:**
- Produces (`types.ts`): `export type Frequency = 'monthly' | 'yearly'`
- Produces (`date.ts`): `daysInMonth(year: number, month: number): number`, `oneYearBefore(date: IsoDate): IsoDate`(2월 29일 → 전년 2월 28일)
- Produces (`recurring.ts`):
  - `interface RecurrencePattern { frequency: Frequency; anchorDate: IsoDate; endMonth: YearMonth | null }`
  - `occurrenceAt(p: RecurrencePattern, k: number): IsoDate`: 종료 무시
  - `occurrencesBetween(p, from: IsoDate, to: IsoDate): IsoDate[]`: 양 끝 포함, anchor 이후·종료 이내, 오름차순
  - `firstOccurrenceAfter(p, date: IsoDate): IsoDate | null`: `date`보다 뒤인 첫 회차(종료 반영)
  - `isOccurrence(p, date: IsoDate): boolean`
  - `endMonthBefore(p, occurrence: IsoDate): YearMonth | null`: 그 회차 직전 기간의 종료 달. 매월은 전달, 매년은 `전년-anchor월`. 첫 회차면 `null`
  - `endLabel(p): string | null`: `2027년 3월까지` / `2030년까지`
  - `periodLabel(frequency, endMonth: YearMonth): string`: 매월 `2027년 1월`, 매년 `2027년`
  - `scheduleLabel(p): string`: `매월 25일` / `매년 6월 30일`

- [ ] **Step 1: 실패하는 테스트 쓰기** (`recurring.test.ts`)

```ts
const monthly = (anchorDate: string, endMonth: string | null = null) => ({ frequency: 'monthly' as const, anchorDate, endMonth })
const yearly = (anchorDate: string, endMonth: string | null = null) => ({ frequency: 'yearly' as const, anchorDate, endMonth })

it('매월 31일은 없는 달에 말일, 다음 달엔 다시 31일', () => {
  const p = monthly('2027-01-31')
  expect([0, 1, 2, 3].map((k) => occurrenceAt(p, k))).toEqual(['2027-01-31', '2027-02-28', '2027-03-31', '2027-04-30'])
  expect(occurrenceAt(monthly('2028-01-31'), 1)).toBe('2028-02-29')
})
it('매년 2월 29일은 평년에 2월 28일', () => {
  expect([0, 1, 4].map((k) => occurrenceAt(yearly('2028-02-29'), k))).toEqual(['2028-02-29', '2029-02-28', '2032-02-29'])
})
it('기간 안의 회차를 종료 달까지만 돌려준다', () => {
  expect(occurrencesBetween(monthly('2026-11-25', '2027-01'), '2026-01-01', '2027-12-31')).toEqual(['2026-11-25', '2026-12-25', '2027-01-25'])
  expect(occurrencesBetween(monthly('2026-11-25'), '2026-12-01', '2026-12-31')).toEqual(['2026-12-25'])
  expect(occurrencesBetween(monthly('2026-11-25'), '2026-10-01', '2026-10-31')).toEqual([])
  expect(occurrencesBetween(yearly('2026-06-30', '2027-06'), '2026-01-01', '2030-12-31')).toEqual(['2026-06-30', '2027-06-30'])
  expect(occurrencesBetween(monthly('2026-11-25'), '2035-03-01', '2035-03-31')).toEqual(['2035-03-25'])
})
it('다음 회차', () => {
  expect(firstOccurrenceAfter(monthly('2026-11-25'), '2026-11-25')).toBe('2026-12-25')
  expect(firstOccurrenceAfter(monthly('2026-11-25'), '2026-11-01')).toBe('2026-11-25')
  expect(firstOccurrenceAfter(monthly('2026-11-25', '2026-12'), '2026-12-25')).toBeNull()
})
it('회차인지', () => {
  expect(isOccurrence(monthly('2027-01-31'), '2027-02-28')).toBe(true)
  expect(isOccurrence(monthly('2027-01-31'), '2027-02-27')).toBe(false)
  expect(isOccurrence(monthly('2026-11-25'), '2026-10-25')).toBe(false)
})
it('그 회차 직전 기간으로 끝낼 종료 달', () => {
  expect(endMonthBefore(monthly('2026-11-25'), '2027-02-25')).toBe('2027-01')
  expect(endMonthBefore(yearly('2026-06-30'), '2028-06-30')).toBe('2027-06')
  expect(endMonthBefore(monthly('2026-11-25'), '2026-11-25')).toBeNull()
})
it('문구', () => {
  expect(scheduleLabel(monthly('2026-11-25'))).toBe('매월 25일')
  expect(scheduleLabel(yearly('2026-06-30'))).toBe('매년 6월 30일')
  expect(endLabel(monthly('2026-11-25', '2027-03'))).toBe('2027년 3월까지')
  expect(endLabel(yearly('2026-06-30', '2030-06'))).toBe('2030년까지')
  expect(endLabel(monthly('2026-11-25'))).toBeNull()
  expect(periodLabel('monthly', '2027-01')).toBe('2027년 1월')
  expect(periodLabel('yearly', '2027-06')).toBe('2027년')
})
it('1년 전 날짜', () => {
  expect(oneYearBefore('2026-11-29')).toBe('2025-11-29')
  expect(oneYearBefore('2028-02-29')).toBe('2027-02-28')
})
```

- [ ] **Step 2:** `pnpm --filter web exec vitest run src/lib/recurring.test.ts` → FAIL(모듈 없음)
- [ ] **Step 3: 구현.** `occurrencesBetween`·`firstOccurrenceAfter`는 k를 (월 차이 또는 연 차이)로 바로 구해 시작하고, 한두 칸만 앞뒤로 살핀다. 1부터 세며 도는 방식은 2035년 같은 먼 달에서 느려지므로 쓰지 않는다.
- [ ] **Step 4:** 같은 명령 → PASS. `pnpm test` 전체 통과
- [ ] **Step 5: 커밋** `feat: 반복 회차 계산 함수 추가`

---

### Task 2: 반복 항목 저장·채우기·월 내역 조회

**Files:**
- Modify: `apps/web/src/data/types.ts`, `apps/web/src/data/localLedger.ts`
- Modify (픽스처): `apps/web/src/lib/ledger.test.ts`, `apps/web/src/lib/csv.test.ts`. `Transaction`에 새 필드 `null` 추가
- Test: `apps/web/src/data/localLedger.test.ts`

**Interfaces:**
- Produces (`types.ts`):
  - `Transaction`에 `recurringRuleId: string | null`, `occurrenceDate: IsoDate | null`
  - `type RuleContent = Omit<TransactionInput, 'date'>`
  - `interface RuleValues extends RuleContent { from: IsoDate }`
  - `interface RecurringRule { id: string; frequency: Frequency; anchorDate: IsoDate; endMonth: YearMonth | null; values: RuleValues[]; createdAt: string; updatedAt: string }`
  - `interface NewRecurringInput { frequency: Frequency; endMonth: YearMonth | null; transaction: TransactionInput }`. anchorDate는 `transaction.date`다.
  - `interface MonthEntry extends Transaction { planned: boolean }`
- Produces (`localLedger.ts`, 반환 객체):
  - `listRecurringRules(): Promise<RecurringRule[]>`: `createdAt` 순서
  - `createRecurringRule(input: NewRecurringInput, today: IsoDate): Promise<RecurringRule>`: 만든 뒤 채우기까지 한다
  - `runRecurring(today: IsoDate): Promise<number>`: 만든 내역 수
  - `listMonthEntries(month: YearMonth, today: IsoDate): Promise<MonthEntry[]>`
- 내부 헬퍼(이후 태스크가 씀): `valuesAt(rule, date): RuleValues`(`from <= date`인 마지막 원소), `patternOf(rule): RecurrencePattern`, `findOccurrence(state, ruleId, occ, { includeDeleted })`

규칙:
| 경우 | 동작 / 문구(`LedgerError`) |
|---|---|
| 거래 내용 검증 | 기존 `validate`와 같다(금액·날짜·분류·문자 다듬기) |
| `transaction.date < oneYearBefore(today)` | `첫 날짜는 1년 전까지 고를 수 있어요.` |
| `endMonth < monthOf(anchorDate)` | `종료는 시작보다 이를 수 없어요.` |
| 매년인데 `endMonth`의 월 ≠ anchor의 월 | `매년 반복의 종료는 연도로 고르세요.` |
| frequency가 둘 중 하나가 아님 | `반복 주기를 고르세요.` |
| 채우기 | 반복 항목마다 `occurrencesBetween(pattern, anchorDate, today)` 중 (ruleId, occ) 내역이 지운 것 포함 없을 때만 저장. 내용은 `valuesAt(occ)`, `date = occurrenceDate = occ` |
| 월 내역 | 그 달의 살아 있는 내역 + 각 반복 항목의 그 달 회차 중 `> today`이고 (ruleId, occ) 내역이 지운 것 포함 없는 것을 가상 내역으로 만든다. 가상 내역은 `id = rule:<ruleId>:<occ>`, `createdAt/updatedAt = rule.updatedAt`, `deletedAt = null`. 모든 항목에 `planned = recurringRuleId !== null && date > today` |
| 예전 데이터 | `load()`에서 `recurringRules` 없으면 `[]`, 내역의 새 필드 없으면 `null`로 채운다. `isLedgerState`는 `recurringRules`가 있으면 배열인지 확인한다 |

- [ ] **Step 1: 실패하는 테스트 쓰기** (`localLedger.test.ts`에 `describe('반복')` 추가, `today = '2026-11-29'`)

```ts
const salary = { type: 'income', amount: 3_500_000, date: '2026-09-25', categoryId: 'income-1', paymentMethod: null, memo: '월급' } as const

it('예전 데이터에 새 필드를 채워 읽는다', async () => {
  storage.setItem(STORAGE_KEY, JSON.stringify({ version: 1, categories: defaultCategories(), transactions: [{ id: 'old', type: 'expense', amount: 1000, date: '2026-11-01', categoryId: 'expense-1', paymentMethod: null, memo: null, createdAt: 'x', updatedAt: 'x', deletedAt: null }] }))
  const ledger = make()
  expect(await ledger.listRecurringRules()).toEqual([])
  expect((await ledger.listMonthEntries('2026-11', today))[0]).toMatchObject({ id: 'old', recurringRuleId: null, occurrenceDate: null, planned: false })
})
it('지난 날짜로 등록하면 첫 회차부터 오늘까지 채운다', async () => {
  const ledger = make()
  const rule = await ledger.createRecurringRule({ frequency: 'monthly', endMonth: null, transaction: salary }, today)
  expect(rule).toMatchObject({ anchorDate: '2026-09-25', values: [{ from: '2026-09-25', amount: 3_500_000, memo: '월급' }] })
  const nov = await ledger.listMonthEntries('2026-11', today)
  expect(nov).toHaveLength(1)
  expect(nov[0]).toMatchObject({ date: '2026-11-25', occurrenceDate: '2026-11-25', recurringRuleId: rule.id, planned: false })
  expect(await ledger.listMonthEntries('2026-09', today)).toHaveLength(1)
  expect(await ledger.listMonthEntries('2026-08', today)).toHaveLength(0)
})
it('오늘 이후 회차는 저장하지 않고 예정으로 계산한다', async () => {
  const ledger = make()
  const rule = await ledger.createRecurringRule({ frequency: 'monthly', endMonth: '2027-01', transaction: salary }, today)
  const dec = await ledger.listMonthEntries('2026-12', today)
  expect(dec).toEqual([expect.objectContaining({ id: `rule:${rule.id}:2026-12-25`, planned: true, date: '2026-12-25' })])
  expect(await ledger.listMonthEntries('2027-02', today)).toEqual([])
  expect(await ledger.listMonthEntries('2035-03', today)).toEqual([])
  const raw = JSON.parse(storage.getItem(STORAGE_KEY)!)
  expect(raw.transactions).toHaveLength(3) // 9·10·11월만 저장
})
it('계속 항목은 먼 미래 달에도 예정이 보인다', async () => {
  const ledger = make()
  await ledger.createRecurringRule({ frequency: 'monthly', endMonth: null, transaction: salary }, today)
  expect(await ledger.listMonthEntries('2035-03', today)).toEqual([expect.objectContaining({ date: '2035-03-25', planned: true })])
})
it('오늘이 회차 날짜면 예정이 아니라 저장된 내역이다', async () => {
  const ledger = make()
  await ledger.createRecurringRule({ frequency: 'monthly', endMonth: null, transaction: { ...salary, date: '2026-11-29' } }, today)
  expect(await ledger.listMonthEntries('2026-11', today)).toEqual([expect.objectContaining({ date: '2026-11-29', planned: false, id: expect.not.stringMatching(/^rule:/) })])
})
it('채우기를 여러 번, 여러 인스턴스에서 불러도 회차는 하나', async () => {
  const a = make()
  await a.createRecurringRule({ frequency: 'monthly', endMonth: null, transaction: salary }, today)
  const b = make()
  expect(await a.runRecurring('2026-12-26')).toBe(1)
  expect(await b.runRecurring('2026-12-26')).toBe(0)
  expect(await a.listMonthEntries('2026-12', '2026-12-26')).toHaveLength(1)
})
it('지운 회차는 다시 만들지 않는다', async () => {
  const ledger = make()
  await ledger.createRecurringRule({ frequency: 'monthly', endMonth: null, transaction: salary }, today)
  const [nov] = await ledger.listMonthEntries('2026-11', today)
  await ledger.deleteTransaction(nov.id)
  expect(await ledger.runRecurring(today)).toBe(0)
  expect(await ledger.listMonthEntries('2026-11', today)).toHaveLength(0)
})
it('매년 반복', async () => {
  const ledger = make()
  await ledger.createRecurringRule({ frequency: 'yearly', endMonth: '2028-06', transaction: { ...salary, type: 'expense', categoryId: 'expense-4', date: '2026-06-30', amount: 240_000 } }, today)
  expect(await ledger.listMonthEntries('2027-06', today)).toEqual([expect.objectContaining({ planned: true, date: '2027-06-30' })])
  expect(await ledger.listMonthEntries('2029-06', today)).toEqual([])
})
it('등록 검증', async () => {
  const ledger = make()
  await expect(ledger.createRecurringRule({ frequency: 'monthly', endMonth: null, transaction: { ...salary, date: '2025-11-28' } }, today)).rejects.toThrow('1년 전까지')
  await expect(ledger.createRecurringRule({ frequency: 'monthly', endMonth: '2026-08', transaction: salary }, today)).rejects.toThrow('시작보다 이를 수 없어요')
  await expect(ledger.createRecurringRule({ frequency: 'yearly', endMonth: '2027-07', transaction: salary }, today)).rejects.toThrow('연도로 고르세요')
  await expect(ledger.createRecurringRule({ frequency: 'monthly', endMonth: null, transaction: { ...salary, amount: 0 } }, today)).rejects.toThrow('금액')
  expect(await ledger.listRecurringRules()).toEqual([])
})
```

- [ ] **Step 2:** `pnpm --filter web exec vitest run src/data/localLedger.test.ts` → 새 테스트 FAIL
- [ ] **Step 3: 구현.** 타입 추가 후 `ledger.test.ts`·`csv.test.ts` 픽스처에 `recurringRuleId: null, occurrenceDate: null`를 넣는다. 기존 `createTransaction`은 새 필드를 `null`로 저장한다. `updateTransaction`은 두 필드를 보존한다. 채우기는 `load()` → 만들기 → `save()`를 한 번에 하고, 만들기 직전 `storage`에서 다시 읽은 상태로 중복을 확인한다.
- [ ] **Step 4:** 같은 명령 PASS, `pnpm test`·`pnpm build` 통과
- [ ] **Step 5: 커밋** `feat: 반복 항목 저장·채우기와 예정 내역 조회`

---

### Task 3: 회차 단위 고치기·삭제와 반복 항목 관리

**Files:**
- Modify: `apps/web/src/data/types.ts`, `apps/web/src/data/localLedger.ts`
- Test: `apps/web/src/data/localLedger.test.ts`

**Interfaces:**
- Consumes: Task 1 함수들, Task 2 헬퍼
- Produces (`types.ts`): `interface DeletePreview { first: boolean; endMonth: YearMonth | null; recordedCount: number }`
- Produces (`localLedger.ts`):
  - `saveOccurrence(ruleId: string, occurrenceDate: IsoDate, input: TransactionInput): Promise<Transaction>`: '이 내역만'. 살아 있는 저장 내역이 있으면 고치고, 없으면(예정) 새로 저장한다. 날짜는 바꿀 수 있다
  - `updateFromOccurrence(ruleId: string, occurrenceDate: IsoDate, content: RuleContent): Promise<RecurringRule>`: '이후 모두'
  - `previewDeleteFrom(ruleId: string, occurrenceDate: IsoDate): Promise<DeletePreview>`
  - `deleteFromOccurrence(ruleId: string, occurrenceDate: IsoDate): Promise<void>`
  - `updateRule(ruleId: string, change: { content: RuleContent | null; endMonth: YearMonth | null }, today: IsoDate): Promise<RecurringRule>`: `content`가 `null`이면 종료만 바꾼다
  - `endRule(ruleId: string, today: IsoDate): Promise<void>`: 다음 회차에서 `deleteFromOccurrence`
  - `removeRule(ruleId: string, today: IsoDate): Promise<void>`: 끝난 항목만 목록에서 지운다

규칙:
| 경우 | 동작 / 문구 |
|---|---|
| 없는 ruleId | `없는 반복 항목입니다.` |
| occurrenceDate가 회차가 아님(`isOccurrence` false, 종료 밖) | `반복 회차가 아닙니다.` |
| 이후 모두 | `values`에서 `from >= occ` 제거 후 `{ from: occ, ...검증한 content }` 추가(occ가 anchor면 첫 원소 교체). 저장 내역 중 살아 있고 `occurrenceDate >= occ`인 것의 내용 필드(유형·금액·분류·결제수단·메모)를 덮어쓴다. 날짜는 그대로 |
| 삭제 미리보기 | `first = occ === anchorDate`, `endMonth = endMonthBefore(occ)`, `recordedCount` = 살아 있는 저장 내역 중 `occurrenceDate >= occ` 수(first면 전체) |
| 삭제(첫 회차 아님) | `endMonth = endMonthBefore(occ)`, `occurrenceDate >= occ`인 살아 있는 내역 `deletedAt` 기록, `values`의 `from >= occ` 제거 |
| 삭제(첫 회차) | 그 반복의 살아 있는 내역 모두 `deletedAt`, 반복 항목 제거 |
| updateRule: 다음 회차 없음(끝남) | `이미 끝난 반복이에요.` |
| updateRule: `endMonth`가 다음 회차의 달(매년은 해 = `다음 회차 연도-anchor월`)보다 이름 | `종료는 다음 회차가 있는 달보다 이를 수 없어요.` |
| updateRule: content 있음 | 다음 회차에서 '이후 모두'와 같게 적용 |
| updateRule: 종료를 앞당겨 범위 밖이 된 저장 내역(미리 고친 예정) | `deletedAt` |
| endRule: 다음 회차 없음 | `이미 끝난 반복이에요.` |
| removeRule: 다음 회차 있음 | `진행 중인 반복은 반복 끝내기로 끝내세요.` |

- [ ] **Step 1: 실패하는 테스트 쓰기** (today = `'2026-11-29'`, 9월 25일 시작 월급을 공통 준비로)

```ts
it('이 내역만: 저장된 회차는 그것만 바뀐다', async () => {
  const s = await ledger.saveOccurrence(rule.id, '2026-10-25', { ...salary, date: '2026-10-24', amount: 4_000_000 })
  expect(s).toMatchObject({ date: '2026-10-24', occurrenceDate: '2026-10-25', amount: 4_000_000 })
  expect((await ledger.listMonthEntries('2026-11', today))[0].amount).toBe(3_500_000)
})
it('이 내역만: 예정 회차는 고친 값으로 저장되고 여전히 예정', async () => {
  await ledger.saveOccurrence(rule.id, '2027-01-25', { ...salary, date: '2027-02-01', amount: 4_000_000 })
  expect(await ledger.listMonthEntries('2027-01', today)).toEqual([]) // 다른 달로 옮겼으니 원래 달에 다시 생기지 않음
  expect(await ledger.listMonthEntries('2027-02', today)).toEqual([
    expect.objectContaining({ date: '2027-02-01', amount: 4_000_000, planned: true }),
    expect.objectContaining({ date: '2027-02-25', amount: 3_500_000, planned: true }),
  ])
  expect(await ledger.runRecurring('2027-02-02')).toBe(1) // 12월만 새로 저장. 1월 회차는 이미 저장돼 있고 2월 25일은 아직
})
it('이후 모두: 그 회차부터 저장·예정이 모두 바뀌고 이전은 그대로', async () => {
  await ledger.saveOccurrence(rule.id, '2026-11-25', { ...salary, date: '2026-11-21', amount: 1 })
  await ledger.updateFromOccurrence(rule.id, '2026-10-25', { ...content, amount: 3_800_000 })
  expect((await ledger.listMonthEntries('2026-09', today))[0].amount).toBe(3_500_000)
  expect((await ledger.listMonthEntries('2026-10', today))[0].amount).toBe(3_800_000)
  expect((await ledger.listMonthEntries('2026-11', today))[0]).toMatchObject({ amount: 3_800_000, date: '2026-11-21' })
  expect((await ledger.listMonthEntries('2027-05', today))[0].amount).toBe(3_800_000)
})
it('이후 모두를 앞쪽에서 다시 하면 뒤쪽 이력은 덮인다', async () => {
  await ledger.updateFromOccurrence(rule.id, '2027-03-25', { ...content, amount: 3_800_000 })
  await ledger.updateFromOccurrence(rule.id, '2026-12-25', { ...content, amount: 3_600_000 })
  expect((await ledger.listMonthEntries('2027-04', today))[0].amount).toBe(3_600_000)
})
it('삭제: 그 회차부터 끝내고 저장된 이후 내역은 휴지통으로', async () => {
  expect(await ledger.previewDeleteFrom(rule.id, '2026-10-25')).toEqual({ first: false, endMonth: '2026-09', recordedCount: 2 })
  await ledger.deleteFromOccurrence(rule.id, '2026-10-25')
  expect(await ledger.listMonthEntries('2026-09', today)).toHaveLength(1)
  expect(await ledger.listMonthEntries('2026-10', today)).toHaveLength(0)
  expect(await ledger.listMonthEntries('2026-12', today)).toHaveLength(0)
  expect(await ledger.runRecurring('2027-05-01')).toBe(0)
})
it('삭제: 예정 회차에서 지우면 그 전달로 끝난다', async () => {
  await ledger.deleteFromOccurrence(rule.id, '2027-02-25')
  expect((await ledger.listRecurringRules())[0].endMonth).toBe('2027-01')
  expect(await ledger.listMonthEntries('2027-01', today)).toHaveLength(1)
  expect(await ledger.listMonthEntries('2027-02', today)).toHaveLength(0)
})
it('삭제: 첫 회차면 반복 항목과 내역이 모두 없어진다', async () => {
  expect(await ledger.previewDeleteFrom(rule.id, '2026-09-25')).toEqual({ first: true, endMonth: null, recordedCount: 3 })
  await ledger.deleteFromOccurrence(rule.id, '2026-09-25')
  expect(await ledger.listRecurringRules()).toEqual([])
  expect(await ledger.listMonthEntries('2026-11', today)).toHaveLength(0)
})
it('회차가 아닌 날짜는 막는다', async () => {
  await expect(ledger.deleteFromOccurrence(rule.id, '2026-10-24')).rejects.toThrow('반복 회차가 아닙니다')
  await expect(ledger.updateFromOccurrence('nope', '2026-10-25', content)).rejects.toThrow('없는 반복 항목')
})
it('반복 항목 고치기: 내용은 다음 회차부터, 종료만 바꾸면 미리 고친 회차는 그대로', async () => {
  await ledger.saveOccurrence(rule.id, '2027-01-25', { ...salary, date: '2027-01-25', amount: 9 })
  await ledger.updateRule(rule.id, { content: null, endMonth: '2027-06' }, today)
  expect((await ledger.listMonthEntries('2027-01', today))[0].amount).toBe(9)
  await ledger.updateRule(rule.id, { content: { ...content, amount: 3_700_000 }, endMonth: '2027-06' }, today)
  expect((await ledger.listMonthEntries('2026-11', today))[0].amount).toBe(3_500_000)
  expect((await ledger.listMonthEntries('2026-12', today))[0].amount).toBe(3_700_000)
  expect((await ledger.listMonthEntries('2027-01', today))[0].amount).toBe(3_700_000)
})
it('반복 항목 고치기: 종료는 다음 회차 달보다 이를 수 없고, 앞당기면 범위 밖 미리 고친 회차는 휴지통', async () => {
  await expect(ledger.updateRule(rule.id, { content: null, endMonth: '2026-11' }, today)).rejects.toThrow('다음 회차가 있는 달보다')
  await ledger.saveOccurrence(rule.id, '2027-03-25', { ...salary, date: '2027-03-25', amount: 9 })
  await ledger.updateRule(rule.id, { content: null, endMonth: '2027-01' }, today)
  expect(await ledger.listMonthEntries('2027-03', today)).toEqual([])
})
it('반복 끝내기와 목록에서 지우기', async () => {
  await expect(ledger.removeRule(rule.id, today)).rejects.toThrow('반복 끝내기로')
  await ledger.endRule(rule.id, today)
  expect(await ledger.listMonthEntries('2026-11', today)).toHaveLength(1) // 기록된 건 남음
  expect(await ledger.listMonthEntries('2026-12', today)).toHaveLength(0)
  await expect(ledger.endRule(rule.id, today)).rejects.toThrow('이미 끝난 반복')
  await expect(ledger.updateRule(rule.id, { content: null, endMonth: null }, today)).rejects.toThrow('이미 끝난 반복')
  await ledger.removeRule(rule.id, today)
  expect(await ledger.listRecurringRules()).toEqual([])
  expect((await ledger.listMonthEntries('2026-11', today))[0].recurringRuleId).toBe(rule.id)
})
```

(`content`는 `salary`에서 `date`를 뺀 `RuleContent`다.)

- [ ] **Step 2:** 실행 → FAIL
- [ ] **Step 3: 구현**
- [ ] **Step 4:** PASS, `pnpm test`·`pnpm build`
- [ ] **Step 5: 커밋** `feat: 반복 회차 고치기·삭제와 반복 항목 관리`

---

### Task 4: 쿼리 훅, 오늘·채우기, 예정을 뺀 합계와 목록 표시

**Files:**
- Modify: `apps/web/src/data/queries.ts`, `apps/web/src/lib/ledger.ts`, `apps/web/src/lib/ledger.test.ts`
- Modify: `apps/web/src/App.tsx`, `apps/web/src/components/TransactionList.tsx`, `apps/web/src/components/MonthSummary.tsx`, `apps/web/src/styles.css`

**Interfaces:**
- Produces (`queries.ts`):
  - `useToday(): IsoDate`: `todayKST()` 상태. `visibilitychange`(visible)와 `focus`에서 다시 계산
  - `useRecurringCatchUp(today: IsoDate): void`: `today`가 바뀔 때마다 `runRecurring(today)`, 1건 이상이면 `ledgerKeys.all` 무효화
  - `useMonthEntries(month, today)`: 키 `['ledger', 'entries', month, today]`
  - `useRecurringRules()`: 키 `['ledger', 'recurring']`
  - 뮤테이션 훅(성공 시 `ledgerKeys.all` 무효화): `useCreateRecurring()`(입력 `NewRecurringInput`, today는 훅 안에서 `todayKST()`), `useSaveOccurrence()`, `useUpdateFromOccurrence()`, `useDeleteFromOccurrence()`, `useUpdateRule()`, `useEndRule()`, `useRemoveRule()`
  - `useDeletePreview(ruleId: string, occurrenceDate: IsoDate, enabled: boolean)`: useQuery
- Produces (`lib/ledger.ts`): `groupByDay<T extends Transaction>(txs: readonly T[], categories, counts?: (t: T) => boolean): DayGroup<T>[]`. 일별 합계는 `counts`가 true인 것만 센다. 기본은 모두
- `useTransactions`는 지운다(App이 더는 안 씀). `listTransactions`는 저장소에 남긴다.

- [ ] **Step 1: 실패하는 테스트** (`ledger.test.ts`)

```ts
it('groupByDay는 세지 않을 내역을 목록에는 두고 일별 합계에서 뺀다', () => {
  const planned = tx({ amount: 9_999, date: '2026-11-28' })
  const groups = groupByDay([...sample, planned], categories, (t) => t !== planned)
  const day = groups.find((g) => g.date === '2026-11-28')!
  expect(day.items).toContain(planned)
  expect(day.expense).toBe(60_000)
})
```

- [ ] **Step 2:** `pnpm --filter web exec vitest run src/lib/ledger.test.ts` → FAIL
- [ ] **Step 3: 구현**
  - `groupByDay`를 바꾸고 훅을 추가한다.
  - `App.tsx`:
    - `today = useToday()`, `useRecurringCatchUp(today)`를 둔다.
    - `entries = useMonthEntries(month, today)`, `real = entries.filter(e => !e.planned)`로 나눈다.
    - `real`로 계산하는 것: `totals = summarize(real)`, 지난달 비교(지난달도 `useMonthEntries`의 real), CSV, `CategoryBreakdown`
    - `planned = summarize(entries.filter(e => e.planned))`를 `MonthSummary`에 넘긴다.
    - `TransactionList`에는 `entries`를 넘긴다.
  - `TransactionList`:
    - props를 `MonthEntry[]`로 바꾸고 `groupByDay(entries, categories, e => !e.planned)`를 쓴다.
    - 예정 행에는 `row-planned` 클래스(본문·금액 `--ink-soft`)와 `예정` 태그를 붙이고, 저장된 반복 행에는 `반복` 태그를 붙인다.
    - `onSelect(entry: MonthEntry)`
  - `MonthSummary`: `planned: Totals` prop을 받는다. `planned.income > 0` 또는 `planned.expense > 0`이면 안내에 `예정 반복 수입 X원 · 지출 Y원`을 덧붙인다(0인 쪽은 뺀다).
- [ ] **Step 4:** 테스트 PASS, `pnpm test && pnpm lint && pnpm build`
- [ ] **Step 5: 화면 확인** (Review Focus 1)
  - 콘솔에서 `gagyeboo:v1`에 반복 항목 하나(매월 25일, 9월 시작)를 넣고 새로고침한다.
    - 9·10·11월에는 `반복` 태그가 붙는다.
    - 12월에는 흐린 `예정` 행이 보이고, 12월 수입 합계는 0원이며, 안내에 "예정 반복 수입 3,500,000원"이 나온다.
    - 11월 CSV에는 11월 25일만 있다.
  - 채우기가 실제로 도는지도 본다. 회차 날짜를 오늘로 둔 반복 항목을 넣고 새로고침하면, 예정이 아니라 `반복` 태그로 보인다.
- [ ] **Step 6: 커밋** `feat: 앱을 열 때 반복 채우기와 예정 내역 표시`

---

### Task 5: 기록 화면 — 반복 등록

**Files:**
- Create: `apps/web/src/components/RecurringFields.tsx`
- Modify: `apps/web/src/components/EntrySheet.tsx`, `apps/web/src/App.tsx`, `apps/web/src/styles.css`

**Interfaces:**
- Produces (`EntrySheet.tsx`):
  ```ts
  export type EntryTarget =
    | { kind: 'new'; recurring: boolean }
    | { kind: 'entry'; entry: MonthEntry }
    | { kind: 'rule'; rule: RecurringRule }
  ```
  props: `{ target: EntryTarget; categories; usage; paymentMethods; rules: readonly RecurringRule[]; today: IsoDate; onClose(): void; onSaved?(date: IsoDate): void }`. 이 태스크는 `new`만 새로 다루고, `entry`는 기존 고치기 동작을 유지한다(Task 6에서 반복 내역 분기).
- Produces (`RecurringFields.tsx`):
  ```ts
  props: {
    mode: 'new' | 'rule'
    enabled: boolean; onEnabledChange(v: boolean): void   // rule 모드는 스위치 없이 항상 켜짐
    frequency: Frequency; onFrequencyChange(f: Frequency): void   // rule 모드는 읽기 전용 글자
    anchorDate: IsoDate
    endMonth: YearMonth | null; onEndMonthChange(m: YearMonth | null): void
    minEndMonth: YearMonth
    pastCount: number
  }
  ```
  - 칸 모양: `.recurring` 상자(`--accent-soft` 면, 둥근 12px). 첫 줄은 `반복` 글자 + `.switch`(분류 관리의 스위치 재사용, `role="switch"`)다.
  - 켜면 다음이 나온다.
    - `매월 | 매년` 전환(`.type-toggle` 재사용)
    - 안내 `.recurring-hint`(`--accent` 굵게): `scheduleLabel` + `에 기록돼요`. anchor의 일이 29~31이고 매월이면 ` · 없는 달은 말일에 기록돼요`를 붙인다.
    - `종료 (선택)`: 매월은 연 `<select>`(첫 옵션 `없음(계속)`, minEndMonth의 연도부터 +10년)와, 연을 고르면 나오는 월 `<select>`(min보다 이른 달은 `disabled`). 매년은 연 `<select>`만 두고 `${연}-${anchor월}`로 넘긴다.
    - `pastCount >= 2`이면 `지난 회차를 포함해 N건이 바로 기록돼요`
- EntrySheet `new` 모드:
  - 메모 아래에 `RecurringFields`(mode `new`, 초기 `enabled = target.recurring`)를 둔다.
  - `pastCount`는 날짜가 오늘 이전일 때 `occurrencesBetween({frequency, anchorDate: date, endMonth}, date, today).length`이고, 아니면 0이다.
  - `enabled`면 저장 버튼 문구가 `반복 등록`이고, `useCreateRecurring`으로 `{ frequency, endMonth, transaction }`을 보낸다. 성공하면 `onSaved(date)` 후 닫는다.
  - 날짜를 바꿔 `endMonth < monthOf(date)`가 되면 `endMonth`를 `null`로 되돌린다.
- App:
  - `editing` 상태를 `EntryTarget | null`로 바꾼다. `+ 기록`은 `{ kind: 'new', recurring: false }`, 목록 행은 `{ kind: 'entry', entry }`다.
  - `rules = useRecurringRules().data ?? []`를 넘긴다.
  - 예정(가상) 행을 눌렀을 때 Task 6 전까지는 기존 고치기 화면이 `updateTransaction`을 부르므로 실패한다. 이 태스크에서는 반복 내역이면 일단 기존 화면을 쓰되, 저장 버튼을 숨기는 정도로 막아 둔다. Task 6에서 대체한다.

- [ ] **Step 1: 구현**
- [ ] **Step 2:** `pnpm lint && pnpm build`
- [ ] **Step 3: 화면 확인** (390×844)
  1. `+ 기록` → 수입 3,500,000 → 급여 → 날짜 11월 25일 → `반복` 켜기. 안내 `매월 25일에 기록돼요`가 나오고, 버튼이 `반복 등록`이다.
  2. 저장한다. 11월에 `반복` 행이 생기고, 12월로 가면 `예정` 행이 있고 합계에 안 들어간다.
  3. 다시 등록할 때 날짜를 9월 30일로 하면 `지난 회차를 포함해 3건이 바로 기록돼요`가 나온다. 매월 31일이면 `없는 달은 말일에 기록돼요`가 붙는다.
  4. 종료를 2027년 1월로 하면 2027년 2월이 비어 있다. 매년으로 바꾸면 종료가 연 선택 하나가 된다.
  5. 날짜를 2025년 10월로 하면 `첫 날짜는 1년 전까지 고를 수 있어요.`
  6. 반복을 끄고 저장하면 평소처럼 한 건만 기록된다(단계가 늘지 않는다).
- [ ] **Step 4: 커밋** `feat: 기록 화면에서 반복 등록`

---

### Task 6: 기록 화면 — 반복 내역 고치기·삭제

**Files:**
- Modify: `apps/web/src/components/EntrySheet.tsx`, `apps/web/src/styles.css`

**Interfaces:**
- Consumes: `useSaveOccurrence`, `useUpdateFromOccurrence`, `useDeleteFromOccurrence`, `useDeletePreview`, `scheduleLabel`, `endLabel`, `periodLabel`

동작(`target.kind === 'entry'`이고 `entry.recurringRuleId`의 반복 항목이 `rules`에 있을 때):
- 제목은 `반복 내역 고치기`다. 폼 맨 위에 `.recurring-info` 상자(`--accent-soft`)를 두고 `반복 · {scheduleLabel} · {monthLabel(anchor 달)}부터`와, 종료가 있으면 ` · {endLabel}`을 보여 준다. 반복 스위치 칸은 없다.
- 버튼 줄:
  - `삭제`(danger)
  - `이 내역만 저장`(바깥선 파랑 `.secondary-button`)
  - `이후 내역도 모두 바꾸기`(`.primary-button`)
  - 좁은 폭에서는 두 저장 버튼이 한 줄씩 내려가도 된다.
- `이 내역만 저장` → `saveOccurrence(ruleId, entry.occurrenceDate, input)`
- `이후 내역도 모두 바꾸기`:
  - 날짜 칸이 화면을 열 때 값과 다르면 `반복 날짜는 바꿀 수 없어요. 이 내역만 저장하거나, 이 회차부터 지우고 새로 등록하세요.`를 `.form-error`에 보여 주고 멈춘다.
  - 아니면 `updateFromOccurrence(ruleId, entry.occurrenceDate, content)`
- `삭제`:
  - 첫 번째 누름에 확인 상태로 바꾸고, `useDeletePreview`의 결과로 버튼 줄 위 `.delete-warning`(빨강 13px)에 안내를 보여 준다.
    - `first`면 `이 반복의 내역이 모두 삭제되고 반복 항목도 없어져요.`
    - 아니면 `이 내역부터 이후 반복 내역이 모두 삭제되고, 반복은 {periodLabel(frequency, endMonth)}로 끝나요.`
    - `recordedCount > 0`이면 ` 기록된 내역 {N}건도 함께 삭제돼요.`를 덧붙인다.
  - 버튼 문구는 `한 번 더 누르면 삭제`다. 두 번째 누름에 `deleteFromOccurrence`를 부른다.
- 반복 항목이 `rules`에 없거나 `recurringRuleId === null`이면 지금의 일반 고치기 화면이다.
- 숨긴 분류 칩: 기존 `originalCategoryId` 규칙대로 그 내역의 분류는 칩에 보인다.

- [ ] **Step 1: 구현** (Task 5에서 막아 둔 임시 처리 제거)
- [ ] **Step 2:** `pnpm lint && pnpm build`
- [ ] **Step 3: 화면 확인 준비**: 9월 25일 시작 월급 반복이 있는 상태
- [ ] **Step 4: 화면 확인** (390과 1440. Review Focus 4·5)
  1. 12월 예정 행 → `이 내역만 저장`으로 4,000,000. 12월만 바뀌고 계속 예정이다.
  2. 2027년 3월 예정 행 → `이후 내역도 모두 바꾸기`로 3,800,000. 2·12월은 그대로, 3·4월은 3,800,000이다.
  3. 날짜를 바꾸고 `이후 내역도 모두 바꾸기` → 날짜 오류가 난다.
  4. 2027년 2월 예정 행 `삭제` → 안내 `…반복은 2027년 1월로 끝나요.`가 나오고, 두 번째 누름 뒤 2월부터 빈다.
  5. 10월 저장 행 `삭제` → `기록된 내역 2건도 함께 삭제돼요.`가 나오고, 지운 뒤 10·11월이 빈다.
  6. 반복 만든 뒤 급여 분류를 숨긴다. 예정 행이 `급여`로 보이고, 고치기에서 급여 칩이 선택돼 있다.
  7. 12월 예정 행을 `이 내역만`으로 날짜를 2027-01-02로 옮긴다. 12월이 비고, 1월에 두 행이 있다.
- [ ] **Step 5: 커밋** `feat: 반복 내역 이 내역만·이후 모두 고치기와 이후 삭제`

---

### Task 7: 반복 항목 화면

**Files:**
- Create: `apps/web/src/components/RecurringManager.tsx`
- Modify: `apps/web/src/components/EntrySheet.tsx`(rule 모드), `apps/web/src/App.tsx`, `apps/web/src/styles.css`

**Interfaces:**
- Produces: `RecurringManager(props: { rules: readonly RecurringRule[]; categories: CategoryMap; monthEntries: readonly MonthEntry[]; today: IsoDate; onClose(): void; onAdd(): void; onEdit(rule: RecurringRule): void })`. `monthEntries`는 이번 달(`monthOf(today)`) 것이다.
- EntrySheet `rule` 모드:
  - 제목은 `반복 항목 고치기`다. 날짜 칸은 없다.
  - `RecurringFields` mode `rule`을 쓴다. `anchorDate = rule.anchorDate`, `minEndMonth`는 다음 회차의 달이다(매년은 `다음 회차 연도-anchor월`).
  - 내용 칸은 `valuesAt(다음 회차)`로 채운다.
  - 버튼:
    - `반복 끝내기`(danger, 두 번 누름. 안내 `앞으로의 반복 내역이 모두 삭제되고 반복이 끝나요. 이미 기록된 내역은 남아요.`) → `endRule`
    - `저장` → `updateRule(ruleId, { content: 내용이 처음과 달라졌으면 content 아니면 null, endMonth })`

화면:
- App: `.sidebar-foot`의 `분류 관리` 다음에 `반복 항목` 글자 버튼을 둔다.
  - 매니저에서 `onEdit` → 매니저를 닫고 `{ kind: 'rule', rule }`로 기록 화면을 연다. 그 기록 화면이 닫히면 매니저를 다시 연다(`returnToRecurring` 상태).
  - `onAdd` → 매니저를 닫고 `{ kind: 'new', recurring: true }`
- 매니저(`.sheet`, 분류 관리와 같은 모양):
  - 합계 카드(`.summary` 모양 재사용): `이번 달 고정 수입`(파랑)과 `이번 달 고정 지출`. 값은 `summarize(monthEntries.filter(e => e.recurringRuleId !== null), categories)`의 income/expense이고, 지운 내역은 이미 빠져 있다. 아래에 작게 `이번 달에 기록됐거나 기록될 반복 항목의 합이에요.`
  - `수입`/`지출` 소제목으로 나눈 목록. 진행 중인 항목은 다음 회차의 유형, 끝난 항목은 마지막 이력의 유형으로 나눈다.
  - 행:
    - 분류 이름, 오른쪽에 금액(수입은 `+`와 파랑)
    - 아래 줄: `scheduleLabel` · 메모 · `다음 {M월 D일}`(올해가 아니면 `{YYYY년 M월 D일}`) · `endLabel`
    - 끝난 항목은 흐리게 + `끝남` 태그를 붙이고, 아래 줄은 `scheduleLabel · {시작 기간} ~ {periodLabel(endMonth)}`이다.
  - 진행 중인 행을 누르면 `onEdit`. 끝난 행을 누르면 그 행이 펼쳐지며(분류 관리의 펼친 행 모양) 안내 `목록에서만 지워요. 이미 기록된 내역은 남아요.`와 `목록에서 지우기` 버튼이 나온다 → `removeRule`
  - 목록 아래 `+ 반복 추가`(분류 관리의 `.category-add-open` 모양)
  - 빈 상태: `아직 반복 항목이 없어요. 월급이나 관리비처럼 정해진 날 생기는 돈을 등록해 보세요.`

- [ ] **Step 1: 구현**
- [ ] **Step 2:** `pnpm lint && pnpm build`
- [ ] **Step 3: 화면 확인** (390과 1440, 320 넘침 확인)
  1. 월급(매월)·관리비(매월)·자동차세(매년 6월)를 등록한다. 매니저 합계가 이번 달 기준과 맞고, 행의 다음 날짜와 종료 문구가 맞는다.
  2. 관리비 행 → 금액 250,000 저장. 다음 회차부터 바뀌고, 이번 달 저장분은 그대로다. 매니저로 돌아온다.
  3. 종료만 2027년 3월로 저장하면 행에 `2027년 3월까지`가 나온다. 다음 회차 달보다 이른 종료는 선택할 수 없다.
  4. `반복 끝내기` 두 번 → 행이 `끝남`이 되고, 예정이 사라지고, 기록된 내역은 남는다. 끝난 행 펼치기 → `목록에서 지우기` → 목록에서 사라지고 내역의 `반복` 태그는 남는다. 그 내역을 누르면 일반 고치기 화면이다.
  5. `+ 반복 추가`를 누르면 반복이 켜진 기록 화면이 열린다.
- [ ] **Step 4: 커밋** `feat: 반복 항목 화면 추가`

---

### Task 8: 문서 정리

**Files:** `docs/features.md`, `README.md`

- [ ] **Step 1: `docs/features.md`**
  - 2.2 '입력 화면에서 반복으로 등록' 비고에 `첫 화면 버전에 있음`을 덧붙인다.
  - 2.3 표:
    - 주기 → `매월 n일, 매년 n월 n일`
    - 시작일·종료일 → `시작은 첫 회차 날짜, 종료는 년·월(매년은 년) 선택. 없으면 계속`
    - 자동 기록 비고 → `첫 화면 버전: 앱을 열 때 지난 회차를 채움. 서버가 생기면 서버 스케줄러로`
    - 수정·일시 중지·삭제 → `수정('이 내역만' / '이후 모두'), 삭제는 그 회차부터 이후 전부와 반복 종료`
    - '놓친 기록 채우기', '예정 항목 표시'에는 `첫 화면 버전에 있음`을 덧붙인다.
  - 3장에 `| 매주 반복, 횟수로 끝내기 | 매월·매년만 쓰기로 결정 |`, `| 반복 일시 중지, 끝난 반복 다시 살리기 | 삭제·종료 월로 대신하기로 결정 |`를 넣는다.
  - 4장 1단계의 `(매월·매주·매년)` → `(매월·매년)`
- [ ] **Step 2: `README.md` '지금 되는 것'**에 다음을 넣는다.
  - `반복 지출·수입: 기록 화면에서 '반복'을 켜 매월·매년으로 등록, 종료 년·월 선택. 앱을 열 때 지난 회차를 기록하고 앞으로의 회차는 '예정'으로 보여 줌(합계 제외)`
  - `반복 내역 고치기: '이 내역만 저장' / '이후 내역도 모두 바꾸기', 삭제하면 그 회차부터 이후가 지워지고 반복이 끝남`
  - `반복 항목 화면: 목록, 이번 달 고정 수입·지출, 설정 고치기, 반복 끝내기`
- [ ] **Step 3:** `pnpm test && pnpm lint && pnpm build`
- [ ] **Step 4: 커밋** `docs: 반복 지출·수입 범위 반영`
