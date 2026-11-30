# 백엔드 3단계: 화면을 서버에 연결 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 화면이 서버 API를 쓰게 바꾸고(SSE로 다른 기기 변경 반영), 브라우저에 있던 기록을 서버로 옮길 수 있게 하며, DB와 서버(화면 포함)를 Docker로 늘 켜 둔다.

**Architecture:** 화면의 `apiLedger`가 장부 코어와 같은 함수 모양으로 `/api`를 부르고 `queries.ts`는 그대로 쓴다. 서버는 `POST /api/import`로 빈 장부에만 옛 기록을 받고, 실사용 컨테이너에서는 화면 빌드까지 같은 주소(8080)로 낸다.

**Tech Stack:** 1·2단계와 같음, Docker(Colima)

**Spec:** `docs/superpowers/specs/2026-11-30-web-server-design.md`

## Global Constraints

- 화면 동작·문구는 그대로(연결 오류 안내와 옮기기 배너만 새로 생김). 화면 테스트·API 테스트는 통과해야 한다.
- 오류 문구(정확히): `서버에 연결할 수 없어요. 맥에서 서버가 켜져 있는지 확인하세요.`, `이 기기에 있던 기록 N건을 서버로 옮길까요?`, `서버에 이미 기록이 있어 이 기기의 기록은 옮기지 않았어요.`, `서버 장부에 이미 기록이 있어 옮길 수 없어요.`
- POST는 `application/json`이어야 한다(2단계 규칙). 화면 클라이언트는 본문이 없어도 `{}`와 JSON 형식으로 보낸다.
- 브라우저 저장소의 옛 기록은 지우지 않고 `gagyeboo:v1:moved:<시각>`으로 보관.
- 실사용: 포트 8080, DB `gagyeboo`, `restart: unless-stopped`. `.env` 파일은 만들지 않는다.
- 화면을 바꾸면 agent-browser로 390·1440 폭 확인(`.claude/rules/web.md`).
- 브랜치 `feat/web-server`.

## Review Focus

1. 서버로 바뀐 뒤에도 기록·반복('이 내역만/이후 모두'·삭제)·분류 관리·분배·달력·CSV가 그대로 된다. → Task 2 화면 확인
2. 두 브라우저를 열고 한쪽에서 적으면 다른 쪽이 새로고침 없이 바뀐다(SSE). → Task 2 화면 확인
3. 옮기기는 서버가 비어 있을 때만 되고, 모든 참조(분류 id·반복 id·분배 묶음)가 새 id로 맞게 이어진다. → Task 1 테스트
4. 서비스 워커가 `/api` 응답을 캐시하지 않는다. → Task 2 확인
5. 실사용 컨테이너를 지웠다 다시 올려도 데이터가 남고, 화면·API가 8080 한 주소에서 된다. → Task 3 확인

---

### Task 1: 서버 — 옛 기록 받기, 화면 내기, 시작 시 마이그레이션

**Files:** `packages/shared/src/ledger/core.ts`(빈 장부에 상태를 통째로 넣는 함수, id 바꾸기), `packages/shared/src/ledger/core.test.ts`, `packages/shared/src/api.ts`(가져오기 본문 모양), `apps/api/src/ledger/import.controller.ts`, `apps/api/src/main.ts`·`configure-app.ts`(정적 파일·SPA, `WEB_DIST`), 마이그레이션 실행(`RUN_MIGRATIONS`), Test `apps/api/test/import.e2e-spec.ts`

- 코어: `importState(local: LedgerState)` — 서버 상태에 내역·반복·분배가 하나라도 있으면 `LedgerError('서버 장부에 이미 기록이 있어 옮길 수 없어요.', 'conflict')`. 아니면 모든 분류·내역·반복·이력·분배 묶음을 새 id로 바꿔 넣고(참조 유지), 반환 `{ categories, transactions, recurringRules, allocations }` 개수
- 들어온 상태는 코어 검증 규칙으로 확인(분류 유형·금액·날짜·참조). 깨졌으면 400
- 정적 파일: `WEB_DIST`가 있으면 그 폴더를 `/`로, `/api`가 아닌 GET의 없는 경로는 `index.html`
- `RUN_MIGRATIONS=true`면 켜질 때 `apps/api/src/db/migrations`를 적용(Drizzle migrator)
- [ ] 테스트 먼저(RED): 빈 서버에 옛 상태(분류 `expense-1` 같은 id, 내역·휴지통·반복·이력 2개·분배) 가져오기 → 개수 맞음, 내역의 분류·반복 id와 분배 묶음이 새 id로 이어짐, `GET /api/entries`에 보임. 다시 가져오기 → 409. 금액이 음수인 내역 → 400. `WEB_DIST`를 임시 폴더로 주고 `/`·`/calendar`가 index.html, `/api/health`는 JSON
- [ ] 구현 → PASS → `pnpm test && pnpm lint && pnpm build`
- [ ] 커밋 `feat: 옛 기록 가져오기와 화면 내기(실사용용)`

### Task 2: 화면 — 서버 연결, SSE, 옮기기 배너

**Files:** `apps/web/src/data/apiLedger.ts`(+테스트), `apps/web/src/data/queries.ts`, `apps/web/src/data/serverEvents.ts`(또는 훅), `apps/web/src/components/MoveLocalBanner.tsx`, `apps/web/src/App.tsx`, `apps/web/vite.config.ts`(proxy, `navigateFallbackDenylist`), 브라우저 저장소 코드(`localLedger.ts`)는 옮기기에서 읽기용으로만

- `apiLedger`: `queries.ts`가 쓰는 모든 함수. 서버 경로는 2단계 표(README의 API 목록). 성공 본문 없음(204)은 `undefined`
- 탭 간 동기화(`useCrossTabSync`), `isPersistent` 안내, `useRecurringCatchUp`은 뺀다
- SSE 훅: 연결·`changed` → `invalidateQueries({ queryKey: ['ledger'] })`, visibilitychange로 다시 보이면 끊겨 있을 때 다시 연결 + 무효화
- 옮기기 배너: spec 4장 그대로
- [ ] 테스트 먼저(RED): `apiLedger`가 경로·메서드·본문·`Content-Type`을 맞게 보내고 오류 `message`로 던지는지(fetch 흉내), 연결 실패 문구. 옮기기: 저장소에 기록이 있을 때만 대상, 성공하면 보관 키로 옮김, 409면 다시 묻지 않음
- [ ] 구현 → PASS → `pnpm test && pnpm lint && pnpm build`
- [ ] 화면 확인(agent-browser, 390·1440): `pnpm dev:api` + `pnpm dev`. 기록·고치기·삭제, 반복 등록·이 내역만·이후 모두·회차 삭제, 분류 추가·이름·삭제(옮기기), 분배 시작·저장, 달력 날짜 기록, CSV. 두 번째 세션(다른 이름)에서 같은 주소를 열어 두고 첫 세션에서 기록하면 두 번째가 바뀌는지. 옛 기록이 있는 브라우저에서 배너·옮기기. 서버를 끈 상태의 오류 문구
- [ ] 커밋 `feat: 화면을 서버 장부에 연결(SSE 반영, 옛 기록 옮기기)`

### Task 3: 실사용 Docker 구성과 문서

**Files:** `Dockerfile`, `.dockerignore`, `docker-compose.yml`(`app` 서비스), README, `docs/features.md`, `.claude/rules/web.md`(필요하면)

- Dockerfile: pnpm 설치 → 의존성 → shared·api·web 빌드 → 실행 이미지에 api dist·필요한 node_modules·web dist·마이그레이션. `WEB_DIST`, `RUN_MIGRATIONS=true`, `DATABASE_URL=postgres://gagyeboo:gagyeboo@db:5432/gagyeboo`
- compose `app`: `build: .`, `ports: ['8080:3000']`, `depends_on: db (service_healthy)`, `restart: unless-stopped`
- [ ] `docker compose up -d --build` → `curl http://localhost:8080/api/health`, `http://192.168.0.5:8080/` 화면이 뜨고 기록이 저장됨(agent-browser 한 번). `docker compose down && docker compose up -d` 뒤에도 기록이 남음. 확인 뒤 컨테이너는 켜 둔다(실사용)
- [ ] README·features 갱신, `pnpm test && pnpm lint && pnpm build`
- [ ] 커밋 `feat: 실사용 Docker 구성(DB·서버·화면 8080)`
