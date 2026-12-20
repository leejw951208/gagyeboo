# 통계를 스크롤 없이 보기 구현 계획

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** PC(1200px 이상)에서 오른쪽 열을 '분배 | 통계'로 바꿔 보고, 통계를 한 화면 요약으로 줄여 스크롤 없이 네 블록을 본다.

**Architecture:** 접힌 분류 목록에 보일 줄을 고르는 순수 함수(`lib/categorySummary.ts`)와 오른쪽 열 선택 기억(`data/sidePanel.ts`)을 따로 두고 Vitest로 검증한다. 화면은 `CategoryBreakdown`(접기·펼치기, 누적 막대), `StatsPanel`·`MonthTrend`(범례 위치, 막대 높이, 습관 2×2), `App`(오른쪽 열 전환)과 `styles.css`만 바꾼다. API·공통 패키지는 바꾸지 않는다.

**Tech Stack:** React 19, Vite, Vitest, CSS(`apps/web/src/styles.css`), agent-browser

**Spec:** `docs/superpowers/specs/2026-12-20-stats-one-screen-design.md`

## Global Constraints

- 목표: 1200px 이상, 창 높이 800px에서 통계 네 블록의 제목과 핵심 숫자가 스크롤 없이 보이고 기록 버튼에 가리지 않는다.
- 오른쪽 열 기억 키: `gagyeboo:side-panel`, 값 `allocation` | `stats`, 처음·못 읽으면 `allocation`.
- 접힌 분류는 상위 3개 + 한도 80% 이상(`nearLimit`, 넘은 것 포함) 분류. 펼친 상태는 기억하지 않는다.
- 1200px 미만 탭(내역·분배·통계)은 그대로. 통계 계산·API·블록 순서는 바꾸지 않는다.
- 문구·주석은 한국어. 금액은 정수, 표시할 때만 `formatWon`.
- 커밋·푸시는 사용자가 요청할 때만 한다(이 계획에는 커밋 단계가 없다).

## Review Focus

- 한도 넘은 분류가 4위 밖 → 접힌 목록에도 보인다 (Task 1 테스트).
- 합계 제외 분류에 한도가 있고 넘음 → 접힌 목록에 보이고 비율은 적지 않는다 (Task 1 테스트).
- 합계 제외 분류만 있는 달(세는 분류 0개) → 누적 막대 없이 '모두 보기'로 펼칠 수 있다 (Task 1 테스트: rows 빈 배열, hasMore true).
- 분류가 3개 이하이고 합계 제외 분류 없음 → '모두 보기' 버튼이 없다 (Task 1 테스트: hasMore false).
- 저장소에 엉뚱한 값이 있거나 막힘 → 분배로 시작, 오류 없음 (Task 2 테스트).

---

### Task 1: 접힌 분류 목록 고르기

**Files:**
- Create: `apps/web/src/lib/categorySummary.ts`
- Test: `apps/web/src/lib/categorySummary.test.ts`

**Interfaces:**
- Consumes: `CategoryShare`, `LimitStatus` (`@gagyeboo/shared/ledger`). `counted`·`excluded`는 금액이 큰 순서로 이미 정렬돼 온다.
- Produces:
  - `export const SUMMARY_TOP = 3`
  - `export interface SummaryRow { row: CategoryShare; excluded: boolean }`
  - `export function summaryRows(counted: readonly CategoryShare[], excluded: readonly CategoryShare[], limits: ReadonlyMap<string, LimitStatus>): { rows: SummaryRow[]; hasMore: boolean; total: number }`
    - rows: counted 앞 3개 + 그 뒤 counted 중 `nearLimit` + excluded 중 `nearLimit`(이 순서, 각자 금액 순)
    - hasMore: 펼쳤을 때 더 보일 것이 있는지(rows.length < counted.length + excluded.length)
    - total: counted.length + excluded.length('분류 N개 모두 보기'의 N)

- [ ] **Step 1: 실패하는 테스트 작성** — `describe('접힌 분류 목록')`, 분류 줄은 `{ categoryId, name, amount, count: 1, share }`로 만든다.
  - `'상위 3개만 고르고 더 있으면 hasMore'`: counted 5개, 한도 없음 → rows의 categoryId가 앞 3개, 모두 `excluded: false`, hasMore true, total 5
  - `'4위 밖이라도 한도 80% 이상이면 함께'`: counted 5개, 5위에 `nearLimit: true` → rows 4개(1·2·3·5위), hasMore true
  - `'합계 제외 분류는 한도 80% 이상일 때만, excluded: true로'`: excluded 2개 중 1개만 nearLimit → rows 끝에 그 하나만 `excluded: true`
  - `'세는 분류가 없고 합계 제외만 있으면 rows는 비고 펼칠 수 있다'`: counted 0, excluded 1(한도 없음) → rows [], hasMore true, total 1
  - `'3개 이하이고 합계 제외도 없으면 hasMore false'`: counted 2 → rows 2, hasMore false

- [ ] **Step 2: 실패 확인** — Run: `pnpm --filter web test -- categorySummary` / Expected: FAIL (모듈 없음)

- [ ] **Step 3: `summaryRows` 구현** — 위 Interfaces대로.

- [ ] **Step 4: 통과 확인** — Run: `pnpm --filter web test -- categorySummary` / Expected: PASS

### Task 2: 오른쪽 열 선택 기억

**Files:**
- Create: `apps/web/src/data/sidePanel.ts`
- Test: `apps/web/src/data/sidePanel.test.ts`

**Interfaces:**
- Consumes: `StorageLike` (`./localLedger`)
- Produces:
  - `export const SIDE_PANEL_KEY = 'gagyeboo:side-panel'`
  - `export type SidePanel = 'allocation' | 'stats'`
  - `export function readSidePanel(storage: StorageLike | null): SidePanel` — 없음·목록 밖·예외면 `'allocation'`
  - `export function writeSidePanel(storage: StorageLike | null, panel: SidePanel): void` — 예외를 삼킨다

- [ ] **Step 1: 실패하는 테스트 작성** — `data/lastOwner.test.ts`의 `MemoryStorage`·`BrokenStorage` 모양을 그대로 쓴다.
  - `'키는 gagyeboo:side-panel이고 적은 값을 읽는다'`: write 'stats' → getItem이 'stats', read가 'stats'
  - `'없거나 목록 밖 값이면 분배'`: 빈 저장소, `'list'`·`'통계'`·`''` → 모두 'allocation'
  - `'저장소가 없거나 막혀도 오류 없이 분배'`: read(null)·read(Broken) → 'allocation', write 둘 다 not.toThrow

- [ ] **Step 2: 실패 확인** — Run: `pnpm --filter web test -- sidePanel` / Expected: FAIL

- [ ] **Step 3: 구현** — `data/lastOwner.ts`와 같은 모양(try/catch).

- [ ] **Step 4: 통과 확인** — Run: `pnpm --filter web test -- sidePanel` / Expected: PASS

### Task 3: 분류별 지출 접기·펼치기와 누적 막대

**Files:**
- Modify: `apps/web/src/components/CategoryBreakdown.tsx`
- Modify: `apps/web/src/styles.css` (분류별 지출 부분, `.share` 근처)

**Interfaces:**
- Consumes: `summaryRows`, `SummaryRow` (Task 1). 기존 `ShareRow`·`LimitLine`·`percent`·`limitLevel`.
- Produces: `CategoryBreakdown`의 props는 그대로(`{ month, transactions, categories }`).

- [ ] **Step 1: 접힌 상태 구현** — `const [expanded, setExpanded] = useState(false)`. 접혔을 때:
  - counted가 있으면 누적 막대: `<div className="share-stack" aria-hidden="true">` 안에 counted마다 `<span data-cat-color={color} style={{ flexGrow: row.amount }} />`
  - `<ul className="share-compact">`: rows마다 한 줄(뱃지 `size="sm"`, 이름, 비율(`excluded`면 비움), 금액). 한도가 있으면 `data-limit`와 `LimitLine`을 그대로 붙인다(넘으면 금액 빨강).
  - hasMore면 `<button type="button" className="text-button share-more" aria-expanded={false}>분류 {total}개 모두 보기</button>`
- [ ] **Step 2: 펼친 상태** — 지금의 전체 목록(`ol.shares` + `.excluded`)을 그대로 보이고, 아래에 `aria-expanded={true}` 버튼 '접기'.
- [ ] **Step 3: CSS** — `.share-stack`(높이 10px, 둥근 끝, 칸 사이 2px, 칸 최소 폭 2px, 색 `var(--cat)`), `.share-compact li`(뱃지·이름·비율·금액 한 줄, 세로 약 40px, 아래 선), `.share-more`(왼쪽 정렬, 위 여백 8px).
- [ ] **Step 4: 타입 검사** — Run: `pnpm --filter web exec tsc -b` / Expected: 오류 없음

### Task 4: 통계 블록 줄이기

**Files:**
- Modify: `apps/web/src/components/StatsPanel.tsx`
- Modify: `apps/web/src/components/MonthTrend.tsx`
- Modify: `apps/web/src/lib/trendBars.ts:12` (`PLOT_HEIGHT`)
- Modify: `apps/web/src/styles.css` (통계 부분)

**Interfaces:**
- Produces: `MonthTrend.tsx`에서 `export function TrendLegend()`(지금의 `.trend-legend` 마크업). `MonthTrend` 안의 범례는 뺀다.

- [ ] **Step 1: 범례를 제목 줄로** — `StatsPanel`의 '최근 6개월' 블록을 `<div className="stats-head"><h3 …>최근 6개월</h3><TrendLegend /></div>`로. `.stats-head`는 제목과 범례를 한 줄 양 끝에.
- [ ] **Step 2: 막대 낮추기** — `PLOT_HEIGHT` 112 → 72. Run: `pnpm --filter web test -- trendBars` / Expected: PASS (테스트는 상수를 따라간다)
- [ ] **Step 3: 습관 2×2** — `.habits`를 2열 grid, `.habit`은 이름 위·값 아래로 세로 쌓기(왼쪽 정렬), 칸 사이 선은 지운다.
- [ ] **Step 4: 간격** — `.stats-block + .stats-block` 36px → 24px, `.stats-title` padding-top 16px → 첫 블록 0·나머지 4px 수준, `.trend-average` 위 여백 14px → 8px.
- [ ] **Step 5: 확인** — Run: `pnpm --filter web test && pnpm --filter web exec tsc -b` / Expected: PASS, 오류 없음

### Task 5: 오른쪽 열 '분배 | 통계' 전환과 문서

**Files:**
- Modify: `apps/web/src/App.tsx` (`.side-panels` 부분)
- Modify: `apps/web/src/styles.css` (`.panel-switch` 모양 공유, `@media (min-width: 1200px)`)
- Modify: `docs/features.md` (2.7 '분류별 비중, 최근 6개월 추이' 줄)

**Interfaces:**
- Consumes: `readSidePanel`, `writeSidePanel`, `SidePanel` (Task 2), `browserStorage` (`./data/moveLocal`)

- [ ] **Step 1: 상태** — `const [sidePanel, setSidePanel] = useState<SidePanel>(() => readSidePanel(browserStorage()))`. 고르면 state와 `writeSidePanel` 둘 다.
- [ ] **Step 2: 마크업** — `.side-panels` 맨 위에 `<div className="side-switch" role="group" aria-label="오른쪽 칸">` 버튼 '분배'·'통계'(`aria-pressed`). 두 section에 `data-side={sidePanel === 'allocation'}` / `data-side={sidePanel === 'stats'}`.
- [ ] **Step 3: CSS** — `.side-switch`는 1200px 미만에서 `display: none`, 이상에서 2열 grid. 버튼 모양은 `.panel-switch button` 규칙을 함께 쓰게 선택자를 묶는다. 1200px 이상에서 `.side-panels .panel[data-side='false'] { display: none }`, `.side-panels .panel-title`은 다시 화면에서 숨긴다(제목 대신 탭). `.side-panels` gap은 0.
- [ ] **Step 4: 문서** — `docs/features.md` 2.7 해당 줄의 '넓은 화면은 오른쪽 열 분배 아래'를 '넓은 화면은 오른쪽 열 맨 위 '분배 | 통계'로 바꿔 봄(마지막으로 고른 쪽을 기기에 기억, 처음은 분배)'으로, 분류별 비중 설명에 '분류 색 누적 막대와 상위 3개(한도 80% 이상 분류 포함), '분류 N개 모두 보기'로 전체 목록'을 더한다.
- [ ] **Step 5: 확인** — Run: `pnpm --filter web test && pnpm --filter web build && pnpm --filter web lint` / Expected: 모두 통과

### Task 6: 화면 확인

- [ ] **Step 1: 개발 서버** — `API_TARGET=http://localhost:8080 pnpm --filter web dev` (실사용 서버 데이터를 보기만 한다. 기록·수정 금지)
- [ ] **Step 2: 1440×800** — 오른쪽 열 '통계'를 누르고, `.stats-block` 네 개의 아래 끝이 모두 창 높이(800) 안이고 기록 버튼과 겹치는 숫자가 없는지 eval로 재고 스크린샷으로 본다. 새로고침 뒤에도 통계가 먼저 보이는지(기억) 확인한다.
- [ ] **Step 3: 1024×768·390×844** — 탭 배치가 그대로이고 압축된 통계가 깨지지 않는지, '분류 N개 모두 보기'·'접기'가 되는지 본다.
- [ ] **Step 4: 정리** — 개발 서버와 브라우저 세션을 닫는다.
