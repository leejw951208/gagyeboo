# 항목별 분배 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 수입을 생활비·고정비·저축·투자·용돈·비상금 같은 항목으로 나눠 계획하고, 항목에 묶은 분류의 기록으로 이번 달 계획 대비 실제를 본다. 분배는 달마다 따로 남는다.

**Architecture:** 저장소에 '그 달부터 적용되는 분배 한 벌'(`Allocation`) 이력을 더한다. 계산은 순수 함수(`lib/allocation.ts`)로 두고, 첫 화면에 `분배` 탭(`AllocationPanel`)과 설정 시트(`AllocationSettings`)를 붙인다.

**Tech Stack:** React 19, TanStack Query 5, Vitest

**Spec:** `docs/superpowers/specs/2026-11-29-allocation-design.md`

## Global Constraints

- 금액은 원 단위 정수. 계획 금액은 0 이상 `MAX_AMOUNT` 이하.
- `LedgerState`는 `version: 1` 그대로, `allocations` 필드만 더한다(없으면 `[]`로 읽음).
- 분배는 이번 달(`monthOf(today)`)부터만 저장한다. 같은 달 다시 저장하면 덮어쓰고, 미래 달 분배는 만들지 않는다.
- 한 달 분배에서 분류 하나는 항목 하나에만. 수입 분류는 묶지 않는다.
- 기록 화면에는 항목 선택을 넣지 않는다.
- 문구(스펙 그대로): `기본 항목으로 시작`, `이 달은 분배가 없어요.`, `(예정 포함)`, `계획이 수입보다 N원 많아요`, `N원 넘음`, `예정 N원`, `묶지 않은 지출`, `이번 달부터 적용돼요. 지난달 분배는 그대로예요.`, `지난달 분배는 바꿀 수 없어요`, `저장하지 않은 변경을 버릴까요?`
- 기본 항목 순서: 생활비, 고정비, 저축, 투자, 용돈, 비상금. 기본 묶음은 스펙 6장 그대로(이름으로 맞추고 없으면 건너뜀).

## Review Focus

1. 같은 분류를 두 항목에 넣은 입력 → 저장 거부. → Task 2 테스트
2. 같은 달 두 번 저장 → 이력 하나(덮어씀). 다음 달 저장 → 지난달은 그대로. → Task 2 테스트
3. 분류 삭제 → 모든 달 분배에서 그 id가 빠지고, 옮겨 간 내역은 그 달 옮겨 받은 분류의 항목으로 잡힘. → Task 2 테스트
4. 예정 반복 수입은 수입에 들어가고, 예정 반복 지출은 실제가 아니라 예정으로만. → Task 1 테스트
5. 시작할 때 이름이 바뀐 기본 분류는 건너뛰고, 이미 있는 지출 '용돈'은 다시 만들지 않으며, 두 번 시작은 거부. → Task 2 테스트
6. 분배 시작 전 지난달 → `이 달은 분배가 없어요.`만, 시작 버튼 없음. → Task 3 화면 확인

---

### Task 1: 타입과 분배 계산

**Files:** Modify `apps/web/src/data/types.ts`, Create `apps/web/src/lib/allocation.ts`, Test `apps/web/src/lib/allocation.test.ts`

**Interfaces (Produces):**
```ts
// types.ts
export interface AllocationGroup { id: string; name: string; amount: number; categoryIds: string[] }
export interface Allocation { from: YearMonth; groups: AllocationGroup[] }
/** 저장 입력. 새 항목은 id가 null */
export interface AllocationGroupInput { id: string | null; name: string; amount: number; categoryIds: string[] }
export interface MonthAllocation { allocation: Allocation | null; started: boolean }

// lib/allocation.ts
export interface AllocationRow { group: AllocationGroup; actual: number; planned: number }
export interface AllocationSummary {
  income: number      // 기록된 수입 + 예정 반복 수입
  allocated: number   // 계획 합계
  unallocated: number // income - allocated (음수 가능)
  rows: AllocationRow[]
  unmapped: number    // 기록된 지출 중 어느 항목에도 없는 분류의 합
}
export function summarizeAllocation(allocation: Allocation, entries: readonly MonthEntry[]): AllocationSummary
```

- [ ] **Step 1: 실패하는 테스트** (`allocation.test.ts`)
  - `수입은 기록과 예정 반복 수입을 더한다`: 수입 기록 100 + 예정 수입 200 → `income 300`
  - `항목 실제는 묶인 분류의 기록 지출, 예정 지출은 따로`: 생활비(c1) 기록 50 + 예정 30 → `actual 50, planned 30`
  - `합계 제외 분류도 묶이면 실제에 들어간다`: 저축(c-save) 기록 80 → 저축 행 `actual 80`
  - `묶지 않은 분류의 기록 지출은 unmapped`: c9 기록 12 → `unmapped 12`(예정 지출은 넣지 않음)
  - `안 나눈 돈은 음수도 된다`: 계획 합계 500, 수입 300 → `unallocated -200`
- [ ] **Step 2:** `pnpm --filter web exec vitest run src/lib/allocation.test.ts` → FAIL(모듈 없음)
- [ ] **Step 3:** 구현. 분류 id → 항목 Map을 만들어 한 번 훑는다
- [ ] **Step 4:** 같은 명령 PASS, `pnpm test`
- [ ] **Step 5:** 커밋 `feat: 항목별 분배 계산`

### Task 2: 저장소와 훅

**Files:** Modify `apps/web/src/data/localLedger.ts`, `apps/web/src/data/queries.ts`, Test `apps/web/src/data/localLedger.test.ts`

**Interfaces (Produces):**
- `allocationFor(month: YearMonth): Promise<MonthAllocation>`: `from <= month`인 마지막 분배. `started`는 분배가 하나라도 있는지
- `startAllocation(today: IsoDate): Promise<Allocation>`: 이미 있으면 `이미 분배를 시작했어요.`
- `saveAllocation(groups: AllocationGroupInput[], today: IsoDate): Promise<Allocation>`
- 훅: `useAllocation(month)`, `useStartAllocation()`, `useSaveAllocation()`(입력 `{ groups, today }`). 키 `['ledger', 'allocation', month]`

| 검증 | 문구 |
|---|---|
| 이름이 비었음 | `항목 이름을 입력하세요.` |
| 이름 20자 초과 | `항목 이름은 20자까지 쓸 수 있어요.` |
| 이름 겹침(앞뒤 공백·대소문자 무시) | `같은 이름의 항목이 있어요.` |
| 금액이 정수가 아니거나 0 미만·최대 초과 | `계획 금액을 확인하세요.` |
| 없는 분류·수입 분류 | `지출 분류만 묶을 수 있어요.` |
| 분류가 두 항목에 | `분류 하나는 항목 하나에만 묶을 수 있어요.` |

- [ ] **Step 1: 실패하는 테스트** (새 `describe('분배')`, today `2026-11-29`)
  - `시작하면 기본 항목·분류·묶음을 만든다`: 항목 이름 순서 = 기본 6개, 모두 `amount 0`, `from '2026-11'`. 지출 분류에 투자·비상금(합계 제외)·용돈(합계 포함) 생김. 생활비 묶음에 식비(expense-1) 포함, 고정비 = [주거·관리비, 통신] id
  - `시작할 때 이름 바뀐 기본 분류는 건너뛰고 있는 분류는 다시 만들지 않는다`: 식비를 '장보기'로 바꾸고 지출 '용돈'을 미리 만든 뒤 시작 → 생활비에 expense-1 없음, 지출 '용돈'은 하나, 용돈 항목이 그 id를 묶음
  - `두 번 시작은 거부`
  - `같은 달 다시 저장하면 덮어쓰고, 다음 달 저장은 지난달을 남긴다`: 11월 저장 2번 → 이력 1개. today `2026-12-03`으로 저장 → `allocationFor('2026-11')`은 11월 것, `allocationFor('2026-12')`는 새 것, `allocationFor('2027-03')`도 12월 것
  - `시작 전 달은 분배가 없다`: `allocationFor('2026-10')` → `{ allocation: null, started: true }`, 시작 전엔 `started: false`
  - `새 항목은 id를 받고, 기존 항목은 id를 유지한다`
  - 검증 표의 여섯 가지 각각 거부(문구 일부로 단언)
  - `분류를 지우면 모든 달 분배에서 빠진다`: 11월·12월 분배에 외식 → 외식을 기타로 옮겨 삭제 → 두 달 모두 categoryIds에 외식 id 없음
  - `예전 데이터는 분배 없이 읽는다`: `allocations` 없는 저장 데이터 → `started false`
- [ ] **Step 2:** `pnpm --filter web exec vitest run src/data/localLedger.test.ts` → 새 테스트 FAIL
- [ ] **Step 3:** 구현. `normalize`에 `allocations: state.allocations ?? []`. 이력은 `from` 오름차순 유지. 저장은 `monthOf(today)` 이력을 바꾸거나 끝에 붙이고, 그보다 뒤 이력은 만들지 않는다. `deleteCategory`가 모든 이력에서 그 id를 뺀다. 이름 비교는 기존 분류 이름 규칙과 같게(trim, 소문자)
- [ ] **Step 4:** PASS, `pnpm test && pnpm lint && pnpm build`
- [ ] **Step 5:** 커밋 `feat: 항목별 분배 저장소`

### Task 3: 분배 탭

**Files:** Create `apps/web/src/components/AllocationPanel.tsx`, Modify `apps/web/src/App.tsx`, `apps/web/src/styles.css`

**Interfaces:** Consumes `useAllocation`, `useStartAllocation`, `summarizeAllocation`. Props: `month`, `currentMonth`, `today`, `entries: MonthEntry[]`(예정 포함), `onOpenSettings()`

- 상태별 화면:
  - 시작 안 함 + 이번 달 이후를 봄: 한 줄 설명과 `기본 항목으로 시작`. 누르면 시작하고 곧바로 `onOpenSettings()`
  - 그 달 분배 없음(지난달이거나 시작 안 함 + 지난달): `이 달은 분배가 없어요.`
  - 분배 있음: 스펙 6장 스케치대로. 위에 `수입 N원 (예정 포함)`, `나눈 돈 · 안 나눈 돈`(음수면 `계획이 수입보다 N원 많아요` 빨강). 항목 행: 이름, `실제 / 계획`, 막대(실제÷계획, 넘으면 빨강·꽉 참), `남음 N원` 또는 `N원 넘음`(빨강), 계획 0이면 실제만. 예정이 있으면 `예정 N원`. 묶지 않은 지출이 있으면 맨 아래 한 줄. 맨 아래 `분배 설정` 버튼(지난달에도 열림, 읽기 전용)
- App: `Panel`에 `'allocation'`, 탭 버튼 `분배`(내역·분류별 지출 다음). 1200px 이상에서는 오른쪽 열에 분배 → 분류별 지출 순으로 쌓는다(두 섹션을 감싸는 열 요소를 두고 sticky를 그 요소로 옮김)
- 막대는 기존 `.share-track`/`.share-bar` 모양을 따른다

- [ ] **Step 1:** 구현 (설정 시트 자리는 Task 4에서 연결. 이 Task에서는 `onOpenSettings`가 상태만 바꾼다)
- [ ] **Step 2:** `pnpm lint && pnpm build`
- [ ] **Step 3: 화면 확인** (agent-browser, 390·1440): 빈 저장소에서 시작 버튼 → 항목 6줄, 지난달(10월)로 가면 `이 달은 분배가 없어요.`, 생활비 분류로 기록하면 실제가 늘고, 묶지 않은 분류 기록은 맨 아래 줄, 예정 반복 수입이 수입에 들어가 `(예정 포함)`
- [ ] **Step 4:** 커밋 `feat: 분배 탭`

### Task 4: 분배 설정 시트

**Files:** Create `apps/web/src/components/AllocationSettings.tsx`, Modify `apps/web/src/App.tsx`, `apps/web/src/styles.css`

**Interfaces:** Consumes `useSaveAllocation`, `parseAmountInput`, `formatNumber`, 아이콘(`PencilIcon`, `TrashIcon`, `CheckIcon`). Props: `allocation: Allocation`, `categories: Category[]`, `readOnly: boolean`, `today`, `onClose()`

- 임시 상태(draft)로 두고 `저장` 한 번에 `saveAllocation`. 새 항목은 `id: null`
- 항목 줄: 이름(연필로 그 자리 수정, 분류 관리와 같은 모양), 휴지통(임시 삭제, 그 분류는 '묶지 않은 분류'로), 계획 금액 입력칸(숫자만, 천 단위 표시, 비우면 0), 묶인 분류 칩
- 칩을 누르면 그 줄 밑에 `옮길 항목` 칩 목록(다른 항목들 + `묶지 않음`)이 열린다. 하나 고르면 옮기고 닫힌다. 한 번에 하나만
- 맨 아래 `묶지 않은 분류` 칩(지출 분류 중 어디에도 없는 것). 누르면 같은 선택 목록(항목들)
- `+ 항목 추가`: 새 줄(이름 입력칸에 포커스, 금액 0)
- 저장 버튼 위 `이번 달부터 적용돼요. 지난달 분배는 그대로예요.` 오류는 버튼 위 `.inline-error`
- 바뀐 게 있는데 닫기(버튼·배경·Escape) → 시트 아래에 `저장하지 않은 변경을 버릴까요?` + `버리기` `계속 고치기`. dialog `cancel` 이벤트는 막는다
- `readOnly`: 입력·아이콘·칩 비활성, 저장 버튼 대신 `지난달 분배는 바꿀 수 없어요`

- [ ] **Step 1:** 구현, App에서 탭의 `분배 설정`과 시작 직후에 연다(그 달 분배와 `readOnly = month < currentMonth`)
- [ ] **Step 2:** `pnpm lint && pnpm build`
- [ ] **Step 3: 화면 확인** (390·320·1440)
  - 계획 금액을 넣고 저장 → 탭의 계획·남음·안 나눈 돈이 바뀜
  - 칩 옮기기(통신 → 생활비), 묶지 않은 분류 묶기, 항목 추가·이름 변경·삭제 후 저장
  - 다음 달에 저장한 효과: 저장소의 today를 바꿀 수 없으니, 지난달(10월 이전)에서 읽기 전용인지 확인
  - 바꾼 뒤 닫으면 버릴지 묻고, `계속 고치기`는 그대로, `버리기`는 닫힘
  - 중복 이름·분류 중복은 화면에서 막히거나 오류가 보임
  - 320 폭에서 항목 줄이 넘치지 않음
- [ ] **Step 4:** 커밋 `feat: 분배 설정 시트`

### Task 5: 문서

- [ ] `docs/features.md` 2.6: P1 `월 예산, 사용률, 남은 일수 ★`를 `항목별 분배(계획 대비 실제) ★`로, 비고에 `생활비·고정비·저축·투자·용돈·비상금 기본 항목, 분류를 항목에 묶음, 달마다 따로 저장, 이월 없음`. 4장 1단계의 `월 예산`을 `항목별 분배`로. 3장 표에 `| 항목별 이월(봉투 방식) | 매달 새로 시작하는 계획 대비 실제로 결정 |`. 5장 데이터 모델에 `allocations`(household_id, from_month, groups) 줄을 더하고 `budgets` 줄은 지운다
- [ ] README '지금 되는 것'에 `- 항목별 분배: 수입을 생활비·고정비·저축 등으로 나눠 계획하고, 항목에 묶은 분류의 기록으로 이번 달 계획 대비 실제를 봄(달마다 따로 저장)`
- [ ] `pnpm test && pnpm lint && pnpm build`, 커밋 `docs: 항목별 분배 범위 반영`
