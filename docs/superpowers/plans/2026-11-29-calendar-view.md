# 내역 달력 보기 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 내역을 기본 목록으로 두고, 아이콘 버튼으로 달력 보기로 바꾼다. 칸마다 일별 합계를 줄인 금액으로, 날짜를 누르면 그날 내역과 `+ 이 날 기록`.

**Architecture:** 순수 함수 두 개(`calendarWeeks`, `shortWon`)를 lib에 더하고, `TransactionCalendar` 컴포넌트가 기존 `groupByDay`로 실제·예정 합계를 낸다. 그날 내역은 `TransactionList`를 그날 내역만 넘겨 재사용한다. 기록 화면의 새 내역 대상에 날짜를 받을 수 있게 한다.

**Tech Stack:** React 19, Vitest

**Spec:** `docs/superpowers/specs/2026-11-29-calendar-view-design.md`

## Global Constraints

- 기본 보기는 목록. 보기 선택은 저장하지 않는다(App 상태).
- 칸 합계 규칙은 목록의 일별 합계와 같다: `groupByDay(entries, categories, (e) => !e.planned)`.
- 줄인 금액: 1만 미만 `4,500`, 1만 이상 만 단위(100만 미만은 소수 첫째 자리, 끝 `.0` 생략: `1.2만`, `1만`; 100만 이상은 정수: `350만`), 1억 이상 억 단위(10억 미만 소수 첫째 자리: `1.5억`, 이상은 정수: `21억`).
- 일요일 시작, 머리글 일 `--danger`, 토 `--accent`.
- 아이콘은 `components/icons.tsx`의 선 아이콘 방식(`LineIcon`).
- 브랜치 `feat/calendar-view`(아직 머지 안 된 `feat/allocation` 위에서 시작).

## Review Focus

1. 달마다 첫 주 앞 빈칸 수와 마지막 주가 맞아야 한다(1일이 일요일인 달, 토요일인 달, 2월 28일·29일). → Task 1 테스트
2. 반올림 경계: 99,999 → `10만`, 999,999 → `100만`, 9,999 → `9,999`. → Task 1 테스트
3. 다른 달로 넘어가면 선택한 날이 그 달 규칙(이번 달이면 오늘, 아니면 1일)으로 돌아가야 한다. → Task 2 화면 확인
4. `+ 이 날 기록`으로 저장한 뒤 달력이 그 날짜를 계속 보여 줘야 한다. → Task 2 화면 확인

---

### Task 1: 달력 칸과 줄인 금액

**Files:** Modify `apps/web/src/lib/date.ts`, `apps/web/src/lib/money.ts`, Test `apps/web/src/lib/date.test.ts`, `apps/web/src/lib/money.test.ts`

**Interfaces (Produces):**
- `calendarWeeks(month: YearMonth): (IsoDate | null)[][]` — 일요일 시작 주 단위, 빈칸은 null, 각 주 7칸
- `shortWon(amount: number): string`

- [ ] **Step 1: 실패하는 테스트**
  - `calendarWeeks('2026-11')`: 2026-11-01은 일요일 → 첫 주 `['2026-11-01', …, '2026-11-07']`, 5주, 마지막 주 `['2026-11-29','2026-11-30', null×5]`
  - `calendarWeeks('2026-08')`: 8월 1일 토요일 → 첫 주 앞 null 6개, 6주
  - `calendarWeeks('2027-02')`: 28일, 1일 월요일 → 마지막 칸 `'2027-02-28'` 다음 null 6개
  - `shortWon`: 0→`0`, 4500→`4,500`, 9999→`9,999`, 10000→`1만`, 12000→`1.2만`, 125000→`12.5만`, 99999→`10만`, 999999→`100만`, 3500000→`350만`, 12340000→`1234만`, 100000000→`1억`, 150000000→`1.5억`, 2147483647→`21억`
- [ ] **Step 2:** `pnpm --filter web exec vitest run src/lib/date.test.ts src/lib/money.test.ts` → FAIL
- [ ] **Step 3:** 구현
- [ ] **Step 4:** PASS, `pnpm test`
- [ ] **Step 5:** 커밋 `feat: 달력 칸과 줄인 금액`

### Task 2: 달력 보기 화면

**Files:** Create `apps/web/src/components/TransactionCalendar.tsx`, Modify `apps/web/src/components/icons.tsx`(`CalendarIcon`, `ListIcon`), `apps/web/src/components/EntrySheet.tsx`(`{ kind: 'new'; recurring: boolean; date?: IsoDate }`, 초기 날짜 `target.date ?? today`), `apps/web/src/App.tsx`, `apps/web/src/styles.css`

**Interfaces:** Props `{ month, today, transactions: MonthEntry[], categories: CategoryMap, onSelect(entry), onAdd(date) }`

- App: 내역 패널 맨 위 오른쪽에 `.row-icon` 버튼(목록일 때 `CalendarIcon` + `aria-label="달력으로 보기"`, 달력일 때 `ListIcon` + `"목록으로 보기"`). 보기 상태는 App의 `useState<'list' | 'calendar'>('list')`
- 달력: 머리글 7칸, 주마다 7칸 버튼(`aria-label`은 `dayLabel` + 합계 문장, `aria-pressed`는 선택 여부). 칸 안: 날짜 숫자(오늘은 동그라미), 지출 `−` 없이 줄인 금액(검정), 수입 줄인 금액(파랑). 실제가 없고 예정만 있으면 같은 자리에 흐린 글자
- 선택: `month === monthOf(today) ? today : month-01`로 시작, `month`가 바뀌면 다시 계산(`key={month}`로 컴포넌트를 새로 그림)
- 달력 아래: 선택한 날 내역을 `TransactionList`로(그날만 넘김). 없으면 `이 날은 내역이 없어요.` 그 아래 `+ 이 날 기록`(`onAdd(selected)`)
- App `onAdd`: `setEditing({ kind: 'new', recurring: false, date })`

- [ ] **Step 1:** 구현
- [ ] **Step 2:** `pnpm lint && pnpm build`
- [ ] **Step 3: 화면 확인** (agent-browser, 390·320·1440)
  - 버튼으로 목록↔달력 전환, 새로고침하면 목록
  - 칸 금액이 줄인 형식, 수입 파랑, 예정만 있는 날 흐림, 합계 제외 분류는 칸 합계에서 빠짐
  - 날짜 누르면 그날 내역, 내역 누르면 고치기 화면
  - `+ 이 날 기록` → 기록 화면 날짜가 그날, 저장 뒤 달력 유지
  - 지난달로 이동 → 1일 선택, 이번 달로 돌아오면 오늘 선택
  - 320 폭에서 가로 넘침 없음
- [ ] **Step 4:** 커밋 `feat: 내역 달력 보기`

### Task 3: 문서

- [ ] `docs/features.md` 2.7 `달력 보기 ★` 비고 끝에 `. 첫 화면 버전: 내역 위 버튼으로 목록↔달력, 칸에 줄인 금액(1.2만), 날짜를 누르면 그날 내역과 '+ 이 날 기록' 완료`
- [ ] README '지금 되는 것'에 `- 달력 보기: 내역 위 달력 버튼으로 전환, 일별 합계(줄인 금액), 날짜를 누르면 그날 내역과 바로 기록`
- [ ] `pnpm test && pnpm lint && pnpm build`, 커밋 `docs: 달력 보기 반영`
