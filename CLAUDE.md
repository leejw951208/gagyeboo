# CLAUDE.md

## 프로젝트 한 줄 설명
- 한 장부를 함께 쓰는 PWA 가계부. 기능 범위와 우선순위(P1~P3)는 `docs/features.md`

## 구조
- pnpm 모노레포
  - `apps/web` — React + Vite SPA, PWA(`vite-plugin-pwa`)
  - `apps/api` — NestJS
  - `packages/shared` — web·api 공통 DB 표 정의, 타입, zod 스키마
- DB는 PostgreSQL + Drizzle ORM(Docker, 루트 `docker-compose.yml`), 실시간 반영은 SSE
- 로그인 없음. 집 와이파이 안에서만 쓰고, 서버(이 맥) 하나에 장부 하나
- Node·pnpm 버전은 `mise.toml`로 관리한다

## 사용자 동의 없이 건드리지 말 것
- `node_modules/`, `dist/`, `coverage/` — 빌드·테스트 산출물
- `.env*` 파일(`.env.example` 제외)
- 마이그레이션·의존성·공통 패키지·API·화면·자동 기록 규칙은 `.claude/rules/`에 있고, 해당 파일을 다룰 때 로드된다

## 도메인 용어
- **가계부** — 장부 하나. 서버(이 맥)에 하나만 있고, 집 와이파이 안의 기기가 함께 쓴다
- **거래(transaction)** — 수입 또는 지출 1건. `type`은 `income` / `expense` 두 가지뿐
- **카테고리(category)** — 1단계 카테고리. `exclude_from_total`이 켜진 카테고리(저축, 카드대금 등)는 기록은 남지만 지출 합계에서 빠진다
- **결제수단(payment_method)** — 필터·통계용 라벨. 잔액을 관리하지 않는다
- **자동 기록(recurring_rule)** — 정해진 날짜에 거래를 자동으로 만든다. 만들어진 거래는 `recurring_rule_id` + `occurrence_date`로 회차를 구분한다
- **붙여넣기 인식** — 금융 문자를 공통 규칙으로 해석해 거래 초안을 만든다. 카드사별 해석기는 만들지 않는다
