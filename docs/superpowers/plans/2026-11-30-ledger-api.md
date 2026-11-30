# 백엔드 2단계: 장부 API Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 화면의 장부 규칙 코드(`localLedger`)를 공통 패키지의 저장소 독립 코어로 옮기고, 서버는 그 코어를 DB 저장소로 돌려 내역·반복·분배·분류 삭제 API와 SSE를 제공한다.

**Architecture:** `@gagyeboo/shared/ledger`가 순수 장부 코어(`createLedger(store, opts)`)와 타입·도우미를 내보낸다. 화면은 `localStorage` 저장소로, 서버는 요청마다 트랜잭션+전역 잠금 안에서 전체를 읽고 달라진 줄만 쓰는 `DbLedgerStore`로 같은 코어를 돌린다.

**Tech Stack:** 1단계와 같음 + `@nestjs/schedule`

**Spec:** `docs/superpowers/specs/2026-11-30-ledger-api-design.md`

## Global Constraints

- 동작은 지금 화면과 같다. `apps/web/src/data/localLedger.test.ts`의 규칙 테스트가 코어로 옮겨져 그대로 통과해야 한다(문구·결과 같음).
- 1단계 API 테스트(`apps/api/test/*.e2e-spec.ts`)는 고치지 않고 통과해야 한다.
- 화면 테스트 100개는 통과해야 한다(옮긴 테스트는 공통 패키지 쪽에서 통과하면 화면에서 빠져도 됨). 화면 동작은 바뀌지 않는다.
- `@gagyeboo/shared/ledger`는 zod·drizzle을 import하지 않는다(화면 번들).
- 금액 integer, 거래일 date(`mode: 'string'`), 시각 timestamptz. (`recurring_rule_id`, `occurrence_date`) 유니크.
- 마이그레이션은 `pnpm --filter api db:generate --name <이름>`으로 만든다. 손으로 SQL을 쓰지 않는다. 표를 더하면 `tables`에도.
- 오류: `LedgerError(kind)` → 400/404/409, 본문 `{ message }`.
- 서버의 오늘은 `Asia/Seoul`. 테스트는 주입한 시계로 고정.
- 브랜치 `feat/ledger-api`.

## Review Focus

1. 두 요청이 동시에 장부를 바꿔도(반복 채우기 + 내역 추가 등) 회차 중복·잃어버린 쓰기가 없어야 한다(전역 잠금). → Task 2 테스트
2. `save`가 달라진 줄만 쓰고, 지운 줄(분류 삭제·반복 삭제·휴지통 비우기)은 DB에서도 지워진다. 외래 키 순서(분류 삭제 전에 내역 옮기기) 때문에 실패하지 않아야 한다. → Task 2 테스트
3. 반복 '이후 모두' 이력(`recurring_rule_values`)이 바뀌면 그 반복의 이력 줄이 정확히 바뀐 대로 저장된다. → Task 3 테스트
4. 날짜 컬럼이 시간대 때문에 하루 밀리지 않는다(`date`는 문자열로). → Task 2 테스트
5. SSE는 바꾸는 요청이 실패하면 보내지 않는다. 반복 채우기로 새 회차가 없으면 보내지 않는다. → Task 4 테스트

---

### Task 1: 장부 코어를 공통 패키지로

**Files:**
- Move to `packages/shared/src/ledger/`: `apps/web/src/lib/{date,money,recurring,korean,allocation,ledger}.ts`(+ 각 `.test.ts`), `apps/web/src/data/types.ts`, `apps/web/src/data/defaultCategories.ts`, `localLedger.ts`의 규칙 부분 → `ledger/core.ts`
- Create: `packages/shared/src/ledger/index.ts`(모두 내보냄), `packages/shared/src/ledger/core.test.ts`(localLedger.test.ts의 규칙 테스트, 메모리 저장소)
- Modify: `packages/shared/package.json`(exports `./ledger`, 모든 exports에 `"source": "./src/…"` 조건), `apps/web/vite.config.ts`(`resolve.conditions`에 `source` 앞에), `apps/web/src/data/localLedger.ts`(→ `localStorage` 저장소 + `createLedger` 감싸기, 옛 데이터 고치기·깨진 데이터 보관·저장 공간 부족은 여기 남김), 화면의 모든 import, `apps/web/package.json`(`@gagyeboo/shared: workspace:*`)

**Interfaces (Produces):**
```ts
// @gagyeboo/shared/ledger
export interface LedgerState { version: 1; categories: Category[]; transactions: Transaction[]; recurringRules: RecurringRule[]; allocations: Allocation[] }
export interface LedgerStore { load(): Promise<LedgerState>; save(state: LedgerState): Promise<void> }
export type LedgerErrorKind = 'invalid' | 'not_found' | 'conflict'
export class LedgerError extends Error { readonly kind: LedgerErrorKind }
export function createLedger(store: LedgerStore, options?: { now?: () => Date; newId?: () => string }): Ledger
export type Ledger = { /* localLedger의 공개 함수 전부, 같은 이름·인자·반환 */ }
export function freshLedgerState(newId: () => string): LedgerState   // 기본 분류를 담은 빈 장부
// 그리고 지금 web lib·types가 내보내던 것 전부(이름 그대로)
```
- 코어는 `store.load()`가 돌려준 상태를 고쳐 `store.save()`로 넘긴다. 빈 저장소(처음)는 저장소 구현이 `freshLedgerState`로 채운다.
- 웹의 기본 분류 id(`expense-1`…)는 웹 저장소의 fresh 상태에서 지금처럼 만든다(기존 데이터·테스트 호환). 서버는 uuid.
- `CATEGORY_NAME_MAX`는 공통 패키지에 이미 있다. 하나만 남긴다.

- [ ] **Step 1:** 공통 패키지 `ledger/`에 파일을 옮기고(git mv로 이력 유지), 테스트를 메모리 저장소로 돌게 고친다. 화면 저장소 고유 테스트는 화면에 남긴다
- [ ] **Step 2:** `pnpm --filter @gagyeboo/shared test` → 옮긴 테스트 전부 PASS(개수를 보고서에 적는다)
- [ ] **Step 3:** 화면을 `@gagyeboo/shared/ledger`로 연결, `pnpm --filter web test && pnpm --filter web build`
- [ ] **Step 4:** `pnpm test && pnpm lint && pnpm build`, 화면을 띄워 agent-browser로 기록 추가·반복 등록·분배 탭이 그대로 되는지 확인(390폭)
- [ ] **Step 5:** 커밋 `refactor: 장부 규칙 코드를 공통 패키지로 옮김`

### Task 2: 서버 장부 저장소

**Files:** Create `packages/shared/src/db/schema/{transactions,recurring,allocations}.ts`, `apps/api/src/ledger/{db-ledger.store.ts,ledger.module.ts,ledger.service.ts,clock.ts}`, `apps/api/src/common/ledger-error.filter.ts`(또는 기존 필터 확장), migration, Test `apps/api/test/ledger-store.e2e-spec.ts`; Modify `apps/api/src/categories/*`(코어로), `packages/shared/src/db/schema/index.ts`(`tables`)

**Interfaces:**
- `Clock`: `today(): IsoDate`(Asia/Seoul), `now(): Date`. 토큰 `CLOCK`. 테스트는 고정값으로 덮어쓴다
- `LedgerService.run<T>(fn: (ledger: Ledger) => Promise<T>): Promise<T>` — 트랜잭션 + `pg_advisory_xact_lock(고정 키)` + `DbLedgerStore(tx)` + `createLedger(store, { now: clock.now, newId: randomUUID })`
- `DbLedgerStore.load()`: 모든 표 → `LedgerState`(분류가 없으면 `freshLedgerState(randomUUID)`로 채워 다음 `save`에서 넣음). 이때 읽은 상태의 사본을 기억
- `DbLedgerStore.save(state)`: 기억한 사본과 비교해 표마다 넣기·고치기·지우기. 순서: 분류 넣기·고치기 → 반복 항목 → 이력 → 내역 → 분배 → (지우기는 역순: 내역 → 이력 → 반복 항목 → 분류)
- `LedgerError` → `HttpException`(invalid 400, not_found 404, conflict 409)

- [ ] **Step 1: 실패하는 테스트** (`ledger-store.e2e-spec.ts`, LedgerService를 직접 호출)
  - 빈 DB에서 `listCategories` → 17개 저장됨. 다시 불러도 17
  - 내역 추가 → DB `transactions`에 `date`가 그대로(`'2026-11-28'`), 금액 정수
  - 반복 항목(매월, 지난 날짜) 만들기 → 회차 내역과 이력 1줄 저장. `updateFromOccurrence` 뒤 이력 2줄
  - 분류 삭제(내역·휴지통·반복 이력·분배에서 쓰는 분류, moveTo 지정) → 그 분류 줄이 없어지고 외래 키 오류 없음
  - `removeRule`·`deleteFromOccurrence`(첫 회차) → 반복 항목·이력 줄이 지워짐
  - 동시에: `Promise.all`로 내역 추가 10개 + `runRecurring` → 내역 수가 정확, 회차 중복 없음
  - `save`가 바뀌지 않은 줄은 건드리지 않음(분류 `updated_at`이 없으므로 내역 `updated_at`으로 확인: 다른 내역 추가 뒤 기존 내역 `updated_at` 그대로)
- [ ] **Step 2:** `pnpm --filter api test` → FAIL
- [ ] **Step 3:** 구현, `pnpm --filter api db:generate --name ledger`, 분류 컨트롤러를 `LedgerService.run`으로
- [ ] **Step 4:** 1단계 테스트 포함 전부 PASS, `pnpm test && pnpm lint && pnpm build`
- [ ] **Step 5:** 커밋 `feat: 서버 장부 저장소(전체 읽기, 달라진 줄만 쓰기)`

### Task 3: 장부 API

**Files:** Create `apps/api/src/ledger/*.controller.ts`(entries, transactions, recurring, allocations, categories 삭제·참조), `packages/shared/src/api.ts`(요청 본문 zod 스키마: 거래 입력, 반복 입력, 회차 내용, 반복 고치기, 분배 저장), Test `apps/api/test/ledger-api.e2e-spec.ts`

- 요청 본문 zod는 모양만(타입·필수 여부·숫자 정수 여부) 본다. 의미 검증은 코어가 한다(같은 문구가 나오게)
- 경로는 spec 4장 표 그대로. 응답은 코어 반환값 그대로(JSON). 본문 없는 성공은 204
- 날짜 경로 인자(`:date`, `month`)는 형식이 틀리면 400 `날짜를 확인하세요.`

- [ ] **Step 1: 실패하는 테스트**(시계를 `2026-11-29`로 고정)
  - 내역: 추가 201 → `GET /api/entries?month=2026-11`에 보임, 고치기 200, 삭제 204 → 목록에서 빠짐. 잘못된 금액 400 `금액을 1원 이상 정수로 입력하세요.`, 없는 id 404
  - `GET /api/category-usage`, `GET /api/payment-methods` 값
  - 반복: 지난 날짜로 만들기 → 그 달 entries에 회차가 `planned: false`, 다음 달은 `planned: true` 가상 내역. '이 내역만'·'이후 모두'·삭제 미리보기·삭제·반복 고치기·끝내기·목록에서 지우기 각 1개 시나리오(코어 테스트와 같은 기대값)
  - 분류: references, DELETE with moveTo → 옮겨진 내역, moveTo 없이 쓰는 분류 → 400 `옮길 분류를 고르세요.`
  - 분배: 시작 201, 같은 달 두 번 시작 409(`이미 분배를 시작했어요.`), 저장 200, 다른 달 조회
  - 잘못된 경로 인자: `/api/entries?month=2026-13` → 400
- [ ] **Step 2:** FAIL 확인 → **Step 3:** 구현 → **Step 4:** PASS, 전체 검사
- [ ] **Step 5:** 커밋 `feat: 내역·반복·분배·분류 삭제 API`

### Task 4: 반복 채우기 일정과 SSE

**Files:** Create `apps/api/src/events/{events.service.ts,events.controller.ts,changes.interceptor.ts}`, `apps/api/src/ledger/recurring.scheduler.ts`, Test `apps/api/test/events.e2e-spec.ts`; `pnpm --filter api add @nestjs/schedule`

- `EventsService`: `changed()`로 `{ type: 'changed' }`를 모든 연결에 보낸다
- `GET /api/events`: `text/event-stream`, 연결 즉시 `: connected`, 30초마다 `: ping`
- 전역 인터셉터: POST·PATCH·PUT·DELETE가 성공(예외 없음)하면 `changed()`
- 스케줄러: 켜질 때와 매일 0시(Asia/Seoul) `runRecurring(today)`, 만든 회차가 1개 이상이면 `changed()`

- [ ] **Step 1: 실패하는 테스트**: SSE에 붙은 상태에서 내역 추가 → `changed` 받음, 400 실패 → 받지 않음, 스케줄러 함수를 직접 불러 새 회차가 생기면 받음/없으면 안 받음
- [ ] **Step 2~4:** FAIL → 구현 → PASS, 전체 검사
- [ ] **Step 5:** 커밋 `feat: 반복 회차 자동 채우기와 변경 알림(SSE)`

### Task 5: 문서

- [ ] `.claude/rules/recurring.md`를 spec 4장 '문서'대로 고친다(경로 `packages/shared/src/ledger/**`, `apps/api/src/ledger/**` 포함)
- [ ] `.claude/rules/api.md`: "요청마다 전역 잠금 안에서 장부 코어를 돌린다" 한 줄
- [ ] `docs/features.md` 5장: 실제 표(`categories`, `transactions`, `recurring_rules`, `recurring_rule_values`, `allocations`)로. 반복 표의 옛 컬럼(`amount_varies`, `next_run_date` 등)은 3장 '하지 않는 것'의 반복 관련 줄과 맞춘다
- [ ] README: API 목록 요약, `GET /api/events`
- [ ] `pnpm test && pnpm lint && pnpm build`, 커밋 `docs: 장부 API와 반복 규칙 문서 정리`
