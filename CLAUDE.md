# CLAUDE.md

## 프로젝트 한 줄 설명
- 부부 두 사람이 한 장부를 함께 쓰는 PWA 가계부. 기능 범위와 우선순위는 `docs/features.md`

## 구조
- pnpm 모노레포
  - `apps/web` — React + Vite SPA, PWA(`vite-plugin-pwa`)
  - `apps/api` — NestJS
  - `packages/shared` — web·api 공통 타입과 zod 스키마
- DB는 PostgreSQL + Drizzle ORM, 인증은 Better Auth(쿠키 세션), 실시간 반영은 SSE
- Node·pnpm 버전은 `mise.toml`로 관리한다

## 사용자 동의 없이 건드리지 말 것
- `node_modules/`, `dist/`, `coverage/` — 빌드·테스트 산출물
- `.env*` 파일(`.env.example` 제외)
- 마이그레이션·의존성·공통 패키지·API·화면·반복 거래 규칙은 `.claude/rules/`에 있고, 해당 파일을 다룰 때 로드된다

## 항상 지킬 것
- 금액은 원 단위 정수로 다룬다. 소수·float로 계산하거나 저장하지 않는다.
- 거래일은 시간 없는 날짜(`date`)이고 한국 시간 기준이다. 한 달은 1일부터 말일까지로 고정한다.
- 단식부기다. 이체 유형, 계좌·카드 잔액, 순자산은 만들지 않는다.
- 금융 문자 원문은 서버로 보내거나 저장하지 않는다. 기기에서 해석하고 결과만 보낸다.
- `docs/features.md`의 "이번에 하지 않는 것"에 있는 기능은 먼저 묻고 만든다.
- 기능 범위가 바뀌면 `docs/features.md`도 같이 고친다.

## 도메인 용어
- **가계부(household)** — 부부가 함께 쓰는 장부 1개. 멤버는 최대 2명(`household_members`)
- **거래(transaction)** — 수입 또는 지출 1건. `type`은 `income` / `expense` 두 가지뿐
- **분류(category)** — 1단계 분류. `exclude_from_total`이 켜진 분류(저축, 카드대금 등)는 기록은 남지만 지출 합계에서 빠진다
- **결제수단(payment_method)** — 필터·통계용 라벨. 잔액을 관리하지 않는다
- **반복 항목(recurring_rule)** — 정해진 날짜에 거래를 자동으로 만든다. 만들어진 거래는 `recurring_rule_id` + `occurrence_date`로 회차를 구분한다
- **확인 필요(needs_confirm)** — 금액이 바뀌는 반복 항목이 지난 금액으로 만든 거래. 사용자가 금액을 확인하기 전까지 '예상'으로 표시한다
- **붙여넣기 인식** — 금융 문자를 공통 규칙으로 해석해 거래 초안을 만든다. 카드사별 해석기는 만들지 않는다
- **초대 코드(invite)** — 배우자를 가계부에 들이는 6자리 코드. 1회용, 24시간 후 만료

## 브라우저·테스트
- 브라우저로 화면을 확인하거나 디버깅할 때는 `agent-browser`를 쓴다. 처음 쓰기 전에 `agent-browser skills get core`를 실행해 따른다.
- E2E 테스트 코드는 `@playwright/test`로 쓴다. 백엔드 테스트는 Jest(NestJS 기본), 프론트 테스트는 Vitest.

## 작업 방식
- 개인 프로젝트다. 이슈 트래커 없이 `docs/features.md`의 P1~P3 단위로 진행한다.
- 커밋 메시지는 `feat:` / `fix:` / `docs:` / `refactor:` / `test:` / `chore:` 접두어 뒤에 한국어로 쓴다.
- 문서와 코드 주석은 한국어로 쓴다.
