# 백엔드 1단계: 서버 기초 설계

> 작성일: 2026-11-30 · 대상: `apps/api`(새로 만듦), `packages/shared`(새로 만듦), 루트 `docker-compose.yml`

## 1. 왜
지금 장부는 각 브라우저 안(localStorage)에만 저장돼서, PC에서 적은 내역이 폰에 보이지 않고 부부가 한 장부를 같이 쓸 수 없다. 이 맥에서 도는 서버에 장부를 하나 두고, 집 와이파이 안의 기기가 모두 같은 장부를 쓰게 한다. 백엔드는 세 단계로 나눠 만들고, 이 문서는 그 첫 단계다.

| 단계 | 내용 |
|---|---|
| **1. 서버 기초 (이 문서)** | `apps/api`, `packages/shared`, DB 연결과 마이그레이션, 테스트 환경, 첫 API로 분류 목록·추가·고치기 |
| 2. 장부 API | 내역·반복·분배와 분류 삭제(내역을 옮겨야 해서 2단계). 지금 `apps/web/src/data/localLedger.ts`의 규칙을 서버로 옮김. 바뀌면 SSE로 알림 |
| 3. 화면 연결 | 저장소를 서버 호출로 교체, 실시간 반영, 이 기기 기록 가져오기, 실사용 Docker 구성 |

## 2. 목표와 범위
**목표**
- 집 와이파이 안의 기기는 로그인 없이 같은 장부를 읽고 쓴다.
- 2단계가 바로 올라탈 수 있는 뼈대: 모듈 구조, DB 스키마·마이그레이션 흐름, 공통 패키지(검증 규칙), 테스트 환경.
- 그 뼈대가 실제로 도는지 보여 주는 첫 API: 분류 목록·추가·이름 바꾸기·지출 합계 제외 켜고 끄기. 처음 열면 기본 분류를 채운다(지금 화면과 같은 목록).

**하지 않는 것**
- 로그인·가입·사용자 계정, 가계부·멤버 구분, 초대 코드. 집 와이파이 안에서만 쓰므로 들어온 기기를 모두 믿는다(사용자 결정).
- 내역·반복·분배 API, 분류 삭제, SSE — 2단계.
- 화면 연결과 실사용 Docker 구성 — 3단계.
- 인터넷 공개·https 배포.

**실패로 보는 것**
- 개발 중 데이터가 실사용 장부를 건드리는 것.
- 개발할 때마다 손이 많이 가는 것(DB를 매번 따로 띄우거나, 마이그레이션 SQL을 손으로 쓰는 것).
- 서버와 화면이 같은 데이터 모양을 따로따로 정의해 어긋나는 것.

## 3. 지켜야 할 것
- 집 와이파이 안에서만 쓴다. 서버는 이 맥에서 돌고, 폰은 `http://192.168.0.5:<포트>`로 들어온다(https 아님).
- DB는 Docker(Colima)의 `gagyeboo-db` 컨테이너(PostgreSQL 18, `127.0.0.1:5432`, 사용자 `gagyeboo`). 루트 `docker-compose.yml`에 이미 있다.
- 스택: NestJS 12, Drizzle ORM 0.45 + drizzle-kit, PostgreSQL 드라이버 `pg`, zod 4 + drizzle-zod, Jest 30 + supertest. Node 24, pnpm 12(mise).
- 금액은 원 단위 정수(`integer`), 거래일은 `date`, 시각은 `timestamp with time zone`. 서버의 "오늘"은 `Asia/Seoul` 기준.
- `.env*` 파일은 사용자 동의 없이 만들지 않는다(`.env.example`만). 환경 변수가 없어도 개발 기본값으로 바로 돈다.
- 커밋 메시지·주석·문서는 한국어.

## 4. 고려한 방식
**Docker 구성** (사용자 선택: C)
| 방식 | 장단점 |
|---|---|
| A. DB만 Docker | 개발 편함. 실사용 때 서버를 누가 켜 둬야 함 |
| B. 전부 Docker | 상시 켜 두기 좋음. 개발 때마다 다시 빌드라 느림 |
| **C. 개발은 A, 실사용은 B** | 설정이 조금 늘지만 둘 다 맞음. 실사용 구성은 3단계에서 마무리 |

**누가 들어오나** (사용자 선택: 로그인 없음)
| 방식 | 장단점 |
|---|---|
| 초대 코드로 가입 | 손님 가입을 막음. 단계가 늘어남 |
| 가입 순서로 2명까지 | 단순하지만 로그인은 남음 |
| **로그인 없음** | 가장 단순. 집 와이파이에 들어온 기기는 누구나 장부를 보고 고칠 수 있음. 누가 적었는지 알 수 없음 |

## 5. 정한 것 (사용자)
- 집 와이파이 안에서만 쓰고, 서버는 이 맥에서 돌린다.
- Docker는 C안. DB는 Docker로 5432 포트.
- 로그인·가입·초대 코드 없이, 서버 하나에 장부 하나.
- 규칙 파일(`.claude/rules/`)과 `CLAUDE.md`를 이 결정에 맞게 고쳐도 된다.

## 6. 정한 것 (만드는 사람이 정함)
### 단계 나누기
- 로그인이 빠져 1단계가 작아졌으므로, 뼈대가 도는지 보여 줄 첫 API로 분류(목록·추가·고치기)를 넣는다. 분류 삭제는 내역·반복·분배를 옮겨야 하므로 2단계에서 만든다.

### 구조
- `apps/api`: NestJS 앱. 모든 경로는 `/api` 아래. 개발 포트 `3000`. 3단계에서 화면(Vite)이 `/api`를 이 서버로 넘기고, 실사용 Docker에서는 같은 주소로 묶는다(그래서 CORS를 따로 열지 않는다).
- `packages/shared`: **DB 표 정의(Drizzle)와 거기서 만든 zod 스키마·타입을 둔다.** 화면은 `apps/api`를 import할 수 없으므로(dependencies 규칙) 표 정의를 공통 패키지에 둬야 drizzle-zod로 서버·화면이 같은 검증 규칙을 쓴다. `drizzle-orm/pg-core` 표 정의는 Node 전용 모듈이 없어 브라우저에서도 문제없다. 마이그레이션 SQL은 `apps/api/src/db/migrations`에 둔다.
- `packages/shared`는 ESM 패키지다. 타입 검사와 Jest는 `src`를, Node 실행은 `tsc`로 만든 `dist`를 읽는다(`exports` 조건). 서버를 띄우거나 빌드하기 전에 공통 패키지를 빌드한다(루트 `pnpm dev:api`·`pnpm build`가 해 준다). (구현 중 바뀜: 처음에는 빌드 없이 소스를 그대로 쓰려 했으나 Node가 TypeScript 소스를 바로 실행하지 못해 `dist`를 둠)

### DB 나누기
- 한 컨테이너 안에 DB 세 개를 둔다.
  | DB | 쓰임 |
  |---|---|
  | `gagyeboo` | 실사용. 3단계 실사용 Docker 구성이 쓴다 |
  | `gagyeboo_dev` | 개발. `pnpm dev:api`의 기본값 |
  | `gagyeboo_test` | 테스트. 테스트마다 비운다 |
- 서버는 `DATABASE_URL`로 대상을 정하고, 없으면 `gagyeboo_dev`를 쓴다.
- compose에 초기화 SQL을 더해 새 볼륨에서도 `gagyeboo_dev`·`gagyeboo_test`가 생기게 하고, 이미 만든 볼륨에는 이번 작업에서 한 번 만들어 둔다. compose 주석도 고친다.

### DB 표 (이번 단계)
- `categories`: `id`(uuid), `type`(`income`/`expense`), `name`, `sort_order`, `exclude_from_total`, `created_at`. 같은 유형 안에서 이름(앞뒤 공백·대소문자 무시) 중복 불가.
- 가계부 구분이 없으므로 `household_id`는 두지 않는다.
- 기본 분류는 지금 화면(`apps/web/src/data/defaultCategories.ts`)과 같은 목록·순서·합계 제외 값으로, 분류가 하나도 없을 때 처음 조회하면 채운다.

### API (이번 단계)
| 경로 | 설명 |
|---|---|
| `GET /api/health` | 서버·DB 상태 |
| `GET /api/categories` | 전체 분류(유형·순서대로). 비어 있으면 기본 분류를 채운 뒤 돌려줌 |
| `POST /api/categories` | `{ type, name, excludeFromTotal? }` → 같은 유형 맨 뒤에 추가. 수입 분류는 합계 제외가 항상 false |
| `PATCH /api/categories/:id` | `{ name?, excludeFromTotal? }` |

- 요청·응답은 `packages/shared`의 zod 스키마로 검증한다. 화면 쪽 오류 문구와 같게: `분류 이름을 입력하세요.`, `분류 이름은 20자까지 쓸 수 있어요.`, `이미 있는 분류예요.`, `없는 분류입니다.`, `수입인지 지출인지 고르세요.`
- 오류 응답 모양은 `{ message: string }`과 알맞은 HTTP 상태(400·404·409). 화면이 `message`를 그대로 보여 줄 수 있게 한다.
- 2단계가 쓸 공통 부분: zod 검증 파이프, 오류 변환, DB 트랜잭션 도우미.

### 개발·테스트
- 루트 스크립트: `pnpm dev:api`(서버). 기존 `pnpm dev`(화면)는 그대로. `pnpm test`·`pnpm lint`·`pnpm build`가 api·shared까지 돈다.
- `apps/api` 스크립트: `db:generate`, `db:migrate`(drizzle-kit).
- 테스트: Jest + supertest로 실제 DB(`gagyeboo_test`)에 붙는 e2e. 테스트 시작 때 마이그레이션 적용 후 표를 비운다. 순수 함수는 단위 테스트.
- oxlint를 api·shared에도 건다(web과 같은 도구).

### 규칙·문서 고치기 (사용자 동의함)
- `.claude/rules/api.md`: 인증·멤버 확인 줄을 "로그인 없음, 집 와이파이 안에서만"으로 바꾼다. SSE·휴지통·월 집계·시간대 규칙은 그대로.
- `.claude/rules/migrations.md`: 스키마 경로를 `packages/shared/src/db/schema/**`로, "모든 표에 `household_id`" 줄을 지운다.
- `.claude/rules/shared.md`: "DB 표 정의도 여기 둔다"를 더한다.
- `.claude/rules/recurring.md`: 2단계에서 지금 화면의 반복 동작에 맞춰 고친다(이번에는 손대지 않음).
- `CLAUDE.md`: 구조의 "인증은 Better Auth(쿠키 세션)"를 지우고 "로그인 없음(집 와이파이 안에서만)"을 적는다. 도메인 용어에서 '가계부'를 "서버 하나에 장부 하나"로, '초대 코드' 줄을 지운다.
- `docs/features.md`: 2.1 계정·공유를 "로그인 없이 집 와이파이 안 기기가 같은 장부를 씀"으로 고치고, 가입·로그인 유지·초대 코드·작성자 표시·멤버 내보내기·누가 더 썼나·소셜 로그인을 3장 '이번에 하지 않는 것'으로 옮긴다(이유: 로그인 없음). 4장 1단계, 5장 데이터 모델(`users`·`households`·`household_members`·`invites` 삭제, `household_id`·`created_by` 삭제)도 맞춘다.
- README에 서버 실행 방법(`docker compose up -d db` → `pnpm --filter api db:migrate` → `pnpm dev:api`).
- 기술 스택 기억(`tech-stack-decisions`)에서 Better Auth를 지운다.

## 7. 만드는 사람에게 맡기는 것
- 모듈·파일 구성, 함수 이름, 설정 로딩 방식
- `packages/shared`를 서버·Jest가 읽는 구체적인 방법(경로 별칭, tsconfig references 등)
- 테스트 DB 초기화의 구체 방법
