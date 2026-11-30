# 이미 적은 내역의 반복 켜고 끄기 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 일반 내역을 반복으로 바꾸고, 반복 내역에서 '이 내역까지 남기고' 반복을 끌 수 있게 한다.

**Architecture:** 장부 코어에 `makeRecurring`·`endRuleAfter`를 더하고, API 경로 두 개와 화면 클라이언트(`apiLedger`)·훅·기록 화면(`EntrySheet`)을 잇는다.

**Tech Stack:** 기존과 같음(Vitest, Jest e2e, NestJS, React)

**Spec:** `docs/superpowers/specs/2026-12-01-recurring-toggle-design.md`

## Global Constraints
- 기록된 내역(날짜가 오늘 이하)은 반복 끄기로 지우지 않는다.
- 같은 회차를 두 번 만들지 않는다(`makeRecurring` 뒤 채우기에서 이 내역 자리 중복 금지).
- 문구는 spec 4장 그대로. POST는 JSON(본문 없으면 `{}`).
- 화면을 바꾸면 agent-browser로 390·1440 폭 확인. 실사용 DB는 쓰지 않는다.
- 브랜치 `feat/recurring-toggle`.

## Review Focus
1. 1년보다 오래된 내역·종료 달이 날짜보다 이른 입력을 반복으로 바꾸려 할 때 거절되고 내역은 그대로다.
2. 미래 날짜의 일반 내역을 반복으로 바꾸면 예정으로 보이고 같은 회차가 둘 생기지 않는다.
3. '이 내역만'으로 날짜를 앞당겨 둔(이미 기록된) 뒤 회차는 반복 끄기 뒤에도 남는다.
4. 반복 항목이 지워져 연결만 남은 내역도 반복으로 바꿀 수 있다.
5. 끝난 반복의 내역에서는 '반복 끄기'가 보이지 않는다.

---

### Task 1: 장부 코어와 API
**Files:** `packages/shared/src/ledger/core.ts`, `core.test.ts`, `apps/api/src/ledger/transactions.controller.ts`, `recurring.controller.ts`, `apps/api/test/ledger-api.e2e-spec.ts`
- [ ] 코어 테스트 먼저(RED): `makeRecurring` — 지난 날짜 일반 내역 → 이 내역이 첫 회차(id 그대로), 오늘까지 회차 채움, 같은 회차 하나; 미래 날짜 → 예정; 이미 반복 회차면 거절; 반복 항목이 지워진 연결 내역은 받음; 없는 내역 not_found; 휴지통 거절; 1년보다 이른 날짜 거절(내역 그대로). `endRuleAfter` — 지난 회차 → 오늘 뒤 예정 없어지고 기록 남음; 예정 회차 → 그 회차까지 남고 종료 달이 그 달; 앞당겨 기록된 뒤 회차는 남음; 끝난 반복 거절; 회차 아닌 날짜 거절
- [ ] 구현 → PASS
- [ ] e2e 먼저: `POST /api/transactions/:id/recurring` 201·404·400, `POST /api/recurring-rules/:id/occurrences/:date/end` 204·400 → 구현 → PASS
- [ ] 커밋 `feat: 이미 적은 내역을 반복으로 바꾸고 이 내역까지 반복 끄기(코어·API)`

### Task 2: 화면
**Files:** `apps/web/src/data/apiLedger.ts`(+테스트), `queries.ts`, `components/EntrySheet.tsx`, `RecurringFields.tsx`, `styles.css`
- [ ] `apiLedger` 테스트 먼저: 두 함수의 경로·메서드·본문
- [ ] 훅 `useMakeRecurring`, `useEndRuleAfter`. 기록 화면: 일반 내역에 반복 칸·'반복 등록', 반복 내역에 '반복 끄기'와 안내(spec 문구)
- [ ] `pnpm test && pnpm lint && pnpm build`, agent-browser 390·1440(개발 DB에 예시를 넣고 지움)
- [ ] 문서: features·recurring 규칙·README API
- [ ] 커밋 `feat: 내역 고치기에서 반복 켜고 끄기`
