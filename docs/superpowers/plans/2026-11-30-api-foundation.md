# 백엔드 1단계: 서버 기초 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 로그인 없는 집 서버(`apps/api`, NestJS)와 공통 패키지(`packages/shared`)를 만들고, Docker DB에 마이그레이션을 적용해 분류 목록·추가·고치기 API를 돌린다.

**Architecture:** `packages/shared`가 Drizzle 표 정의와 drizzle-zod로 만든 zod 스키마·타입을 내보낸다(ESM, `src`는 타입·테스트용, `dist`는 Node 실행용). `apps/api`는 NestJS 12 + SWC 빌더, `pg` 풀 위의 Drizzle로 DB에 붙고, 모든 경로는 `/api` 아래다. 테스트는 Jest(@swc/jest) + supertest로 `gagyeboo_test` DB에 붙는 e2e다.

**Tech Stack:** NestJS 12.6, TypeScript 6.0(api·shared. web은 7.0 그대로), Drizzle ORM 0.45 + drizzle-kit 0.31, pg 8, zod 4 + drizzle-zod 0.8, Jest 30 + @swc/jest, supertest 7, Vitest 5(shared 단위 테스트), oxlint

**Spec:** `docs/superpowers/specs/2026-11-30-api-foundation-design.md`

## Global Constraints

- 로그인·사용자·가계부 구분 없음. `household_id`, `created_by` 컬럼 없음.
- DB 세 개: `gagyeboo`(실사용), `gagyeboo_dev`(개발 기본), `gagyeboo_test`(테스트). 서버는 `DATABASE_URL`, 없으면 `postgres://gagyeboo:gagyeboo@127.0.0.1:5432/gagyeboo_dev`. 테스트는 `…/gagyeboo_test` 고정.
- 마이그레이션은 `drizzle-kit generate`(`db:generate`)로 만들고 `drizzle-kit migrate`(`db:migrate`)로 적용. `push` 금지. SQL·`meta/` 손으로 고치지 않음. 출력 `apps/api/src/db/migrations`.
- 표 정의 위치: `packages/shared/src/db/schema/*.ts`.
- 모든 API는 `/api` 아래. 오류 응답은 `{ message: string }` + 400/404/409.
- 분류 오류 문구(화면과 같음): `분류 이름을 입력하세요.`, `분류 이름은 20자까지 쓸 수 있어요.`, `이미 있는 분류예요.`, `없는 분류입니다.`, `수입인지 지출인지 고르세요.` 이름 길이는 글자(코드 포인트) 기준 20자, 앞뒤 공백 제거.
- 기본 분류는 `apps/web/src/data/defaultCategories.ts`와 같은 이름·순서·합계 제외(지출 13개, 수입 4개, '저축'만 합계 제외).
- `.env*`는 만들지 않음(`.env.example`만). 의존성은 `pnpm --filter <패키지> add`로. 설치 스크립트 있는 의존성은 `pnpm-workspace.yaml`의 `allowBuilds`에 이유 주석과 함께.
- 브랜치 `feat/api-foundation`(이미 있음. `docker-compose.yml`, `.env.example` 미커밋 상태).

## Review Focus

1. 두 기기가 동시에 처음 분류 목록을 열 때 기본 분류가 두 벌 생기지 않아야 한다. → Task 3 테스트(동시 요청 2개)
2. 이름 중복은 앞뒤 공백·대소문자를 무시하고, 동시에 같은 이름을 넣어도 하나만 들어가야 한다(DB 유니크 인덱스, 위반은 409). → Task 3 테스트
3. 수입 분류는 `excludeFromTotal: true`를 보내도 false로 저장. → Task 3 테스트
4. `PATCH`에 빈 본문·모르는 필드·잘못된 uuid가 와도 500이 아니라 400/404. → Task 3 테스트
5. 공통 패키지를 Node(`dist`)·Jest(`src`)·타입 검사(`src`)가 모두 같은 코드로 읽어야 한다. `pnpm build` 뒤 `pnpm dev:api`가 뜬다. → Task 2 Step 확인

---

### Task 1: 공통 패키지와 분류 표·스키마

**Files:**
- Create: `packages/shared/package.json`, `packages/shared/tsconfig.json`, `packages/shared/tsconfig.build.json`, `packages/shared/src/index.ts`, `packages/shared/src/db/schema/categories.ts`, `packages/shared/src/db/schema/index.ts`, `packages/shared/src/categories.ts`, `packages/shared/src/defaultCategories.ts`
- Test: `packages/shared/src/categories.test.ts`

**Interfaces (Produces):**
```ts
// db/schema/categories.ts
export const transactionType = pgEnum('transaction_type', ['income', 'expense'])
export const categories = pgTable('categories', {
  id: uuid().primaryKey().defaultRandom(),
  type: transactionType().notNull(),
  name: text().notNull(),
  sortOrder: integer('sort_order').notNull(),
  excludeFromTotal: boolean('exclude_from_total').notNull().default(false),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
}, (t) => [uniqueIndex('categories_type_name_key').on(t.type, sql`lower(btrim(${t.name}))`)])

// categories.ts
export const CATEGORY_NAME_MAX = 20
export const categorySchema            // createSelectSchema(categories).omit({ createdAt: true })
export type Category = z.infer<typeof categorySchema>   // { id, type, name, sortOrder, excludeFromTotal }
export const createCategorySchema      // { type, name, excludeFromTotal? } (strict)
export type CreateCategoryInput
export const updateCategorySchema      // { name?, excludeFromTotal? } (strict, 하나 이상)
export type UpdateCategoryInput

// defaultCategories.ts
export interface DefaultCategory { type: 'income' | 'expense'; name: string; sortOrder: number; excludeFromTotal: boolean }
export const DEFAULT_CATEGORIES: readonly DefaultCategory[]
```
- package: `"name": "@gagyeboo/shared"`, `"type": "module"`, `exports["."] = { "types": "./src/index.ts", "default": "./dist/index.js" }`, 스크립트 `build`(`tsc -p tsconfig.build.json`), `dev`(같은 것 `-w`), `test`(`vitest run`), `lint`(`oxlint`). 상대 import는 `.js` 확장자(nodenext).
- 의존성: `drizzle-orm`, `drizzle-zod`, `zod`. 개발: `typescript@~6.0`, `vitest`(web과 같은 버전), `oxlint`(web과 같은 버전).

- [ ] **Step 1: 실패하는 테스트** (`categories.test.ts`)
  - `createCategorySchema`: `{ type: 'expense', name: '  커피 ' }` → name `'커피'`. `name: '   '` → 첫 오류 문구 `분류 이름을 입력하세요.` `'가'.repeat(21)` → `분류 이름은 20자까지 쓸 수 있어요.`, 이모지 20개(코드 포인트 20)는 통과. `type: 'transfer'` → `수입인지 지출인지 고르세요.` 모르는 필드 → 실패
  - `updateCategorySchema`: `{}` → 실패, `{ excludeFromTotal: true }` 통과, `{ name: ' 외식 ' }` → `'외식'`
  - `DEFAULT_CATEGORIES`: 지출 13·수입 4, 지출 첫 '식비'·마지막 '기타', 합계 제외는 지출 '저축' 하나, 유형마다 sortOrder 0부터 연속
- [ ] **Step 2:** `pnpm --filter @gagyeboo/shared test` → FAIL
- [ ] **Step 3:** 구현, `pnpm install`
- [ ] **Step 4:** PASS, `pnpm --filter @gagyeboo/shared build` → `dist/index.js` 생성, `pnpm --filter @gagyeboo/shared lint`
- [ ] **Step 5:** 커밋 `feat: 공통 패키지와 분류 표·검증 스키마`

### Task 2: API 서버 뼈대, DB 연결, 마이그레이션, 테스트 환경

**Files:**
- Create: `apps/api/package.json`, `apps/api/tsconfig.json`, `apps/api/tsconfig.build.json`, `apps/api/nest-cli.json`, `apps/api/.swcrc`, `apps/api/drizzle.config.ts`, `apps/api/jest.config.ts`(또는 json), `apps/api/src/main.ts`, `apps/api/src/app.module.ts`, `apps/api/src/config.ts`, `apps/api/src/db/db.module.ts`, `apps/api/src/db/migrations/*`(생성물), `apps/api/src/health/health.controller.ts`, `apps/api/src/common/http-exception.filter.ts`, `apps/api/src/common/zod-validation.pipe.ts`, `apps/api/test/setup.ts`(마이그레이션·비우기 도우미), `apps/api/test/health.e2e-spec.ts`, `docker/db/init/01-databases.sql`
- Modify: `docker-compose.yml`(init 폴더 마운트·주석), `.env.example`(`DATABASE_URL`, `PORT`), 루트 `package.json`(스크립트), `pnpm-workspace.yaml`(`allowBuilds`)

**Interfaces (Produces):**
- `config.ts`: `databaseUrl(): string`, `port(): number`(기본 3000)
- `DbModule`(global): 토큰 `DB`로 `NodePgDatabase<typeof schema>` 제공, 앱 종료 때 풀 닫음
- `ZodValidationPipe(schema)`: 실패하면 `BadRequestException(첫 오류 message)`
- `HttpExceptionFilter`(전역): `{ message }`로 바꿔 응답. pg 유니크 위반(23505)은 409 `이미 있는 분류예요.`가 아니라 서비스가 처리(필터는 HttpException과 알 수 없는 오류 500 `{ message: '서버 오류가 났어요.' }`만)
- 테스트 도우미: `createTestApp(): Promise<INestApplication>`(전역 접두사·파이프·필터를 `main.ts`와 같은 함수로 설정), `resetDb(db)`(모든 표 `TRUNCATE … RESTART IDENTITY CASCADE`)
- 루트 스크립트: `dev:api` = `pnpm --filter @gagyeboo/shared build && pnpm --parallel --filter @gagyeboo/shared --filter api run dev`, `build` = `pnpm -r build`
- `apps/api` 스크립트: `dev`(`nest start --watch`), `build`(`nest build`), `start`(`node dist/main.js`), `test`(`jest --runInBand`), `lint`, `db:generate`, `db:migrate`
- `main.ts`와 테스트가 같이 쓰는 `configureApp(app)`: `setGlobalPrefix('api')`, 필터 등록, `enableShutdownHooks()`

- [ ] **Step 1: DB 준비** — `docker/db/init/01-databases.sql`(`CREATE DATABASE gagyeboo_dev; CREATE DATABASE gagyeboo_test;`), compose에 `./docker/db/init:/docker-entrypoint-initdb.d:ro` 마운트, 이미 있는 볼륨에는 같은 SQL을 `docker exec gagyeboo-db psql -U gagyeboo -d gagyeboo`로 한 번 실행. 확인: `psql … -l`에 세 DB
- [ ] **Step 2: 실패하는 테스트** `health.e2e-spec.ts`: `GET /api/health` → 200 `{ status: 'ok', db: 'ok' }`, `GET /api/nope` → 404이고 본문에 `message`
- [ ] **Step 3:** `pnpm --filter api test` → FAIL(앱 없음)
- [ ] **Step 4:** 구현. Jest는 `@swc/jest`로 변환(데코레이터·메타데이터 켬), `moduleNameMapper`로 `@gagyeboo/shared`를 `packages/shared/src/index.ts`에, `^(\.{1,2}/.*)\.js$`를 `$1`로. 전역 설정에서 `gagyeboo_test`에 Drizzle `migrate()`
- [ ] **Step 5:** `pnpm --filter api db:generate` → `src/db/migrations`에 `categories` 생성 SQL. `DATABASE_URL` 없이 `pnpm --filter api db:migrate` → `gagyeboo_dev`에 적용
- [ ] **Step 6:** PASS. `pnpm test && pnpm lint && pnpm build`. `pnpm dev:api`를 띄워 `curl localhost:3000/api/health` → ok(확인 뒤 끔)
- [ ] **Step 7:** 커밋 `feat: API 서버 뼈대와 DB 마이그레이션·테스트 환경`

### Task 3: 분류 API

**Files:** Create `apps/api/src/categories/categories.module.ts`, `categories.controller.ts`, `categories.service.ts`, Test `apps/api/test/categories.e2e-spec.ts`

**Interfaces:** Consumes Task 1 스키마·`DEFAULT_CATEGORIES`, Task 2 `DB`·`ZodValidationPipe`·도우미
- `GET /api/categories` → `Category[]`(지출 먼저, 같은 유형은 sortOrder). 비어 있으면 트랜잭션 안에서 `pg_advisory_xact_lock(고정 키)`을 잡고 다시 확인한 뒤 기본 분류를 넣는다
- `POST /api/categories` → 201 `Category`. 같은 유형 `max(sort_order)+1`(없으면 0). 수입이면 `excludeFromTotal` false. 이름 중복(서비스 확인 + 유니크 위반 23505) → 409 `이미 있는 분류예요.`
- `PATCH /api/categories/:id` → 200 `Category`. id가 uuid가 아니거나 없으면 404 `없는 분류입니다.` 수입 분류의 `excludeFromTotal`은 늘 false. 자기 이름 그대로 저장은 중복 아님

- [ ] **Step 1: 실패하는 테스트**
  - 빈 DB에서 `GET` → 17개, 첫 항목 `{ type: 'expense', name: '식비', sortOrder: 0, excludeFromTotal: false }`, '저축'만 합계 제외
  - 빈 DB에서 `GET` 두 개를 동시에(`Promise.all`) → 둘 다 17개, DB 행 수 17
  - `POST { type: 'expense', name: '  커피 ' }` → 201, `name '커피'`, `sortOrder 13`. 다시 `' 커피'`·`'커피'` 대소문자 다른 영문 이름(`'Coffee'`→`'coffee'`) → 409 `이미 있는 분류예요.` 같은 이름을 수입으로는 201
  - 같은 이름 `POST` 두 개 동시 → 하나 201, 하나 409
  - `POST { type: 'income', name: '상여', excludeFromTotal: true }` → `excludeFromTotal false`
  - 검증 오류: 빈 이름·21자·`type: 'transfer'`·모르는 필드 → 400과 해당 문구
  - `PATCH` 이름 바꾸기·합계 제외 켜기 → 200. 다른 분류 이름으로 → 409. 자기 이름 그대로 → 200. `{}` → 400. 없는 uuid·`not-a-uuid` → 404 `없는 분류입니다.`
- [ ] **Step 2:** `pnpm --filter api test` → 새 테스트 FAIL
- [ ] **Step 3:** 구현
- [ ] **Step 4:** PASS, `pnpm test && pnpm lint && pnpm build`. `pnpm dev:api`로 `curl`해 개발 DB에 기본 분류 17개(확인 뒤 끔)
- [ ] **Step 5:** 커밋 `feat: 분류 API(목록·추가·고치기)`

### Task 4: 규칙·문서

- [ ] `.claude/rules/api.md`: 첫 두 줄(멤버 확인, Better Auth)을 `- 로그인이 없다. 집 와이파이 안에서만 쓰고, 들어온 기기를 모두 믿는다. 서버 하나에 장부 하나다.`로 바꾸고, 예산→분배로 용어 맞춤
- [ ] `.claude/rules/migrations.md`: `paths`와 본문의 스키마 경로를 `packages/shared/src/db/schema/**`로, `가계부 데이터 테이블은 모두 household_id를 갖는다.` 삭제, drizzle-zod 줄은 "표 정의와 같은 패키지에서 만든다"로
- [ ] `.claude/rules/shared.md`: `- DB 표 정의(Drizzle)도 여기 둔다. drizzle-orm/pg-core만 쓰고 DB 접속 코드는 두지 않는다.` 추가
- [ ] `CLAUDE.md`: 구조의 Better Auth 줄 → `로그인 없음(집 와이파이 안에서만, 서버 하나에 장부 하나)`. 구조에 `docker-compose.yml`(DB) 한 줄. 도메인 용어 '가계부'를 `장부 하나. 서버(이 맥)에 하나만 있고, 집 와이파이 안 기기가 함께 쓴다`로, '초대 코드' 줄 삭제
- [ ] `docs/features.md`: 2.1 표를 `P1 | 로그인 없이 같은 장부 사용 ★ | 집 와이파이 안 기기는 모두 같은 장부를 읽고 씀`, `P1 | 실시간 동기화 ★ | 한 기기에서 적으면 다른 기기에 바로 반영` 두 줄로. 3장에 `| 가입·로그인, 초대 코드, 작성자 표시, 멤버 관리, 누가 더 썼나, 소셜 로그인 | 집 와이파이 안에서만 쓰고 로그인을 두지 않기로 결정 |`. 4장 1단계 첫 줄을 `서버에 장부 저장(로그인 없음), 실시간 동기화`로. 5장에서 `users`·`households`·`household_members` 줄 삭제, 나머지 표의 `household_id`·`created_by` 삭제, 맨 위에 "서버 하나에 장부 하나라 가계부 구분 컬럼이 없다" 한 줄
- [ ] README: '서버 실행' 절(`colima start`, `docker compose up -d db`, `pnpm --filter api db:migrate`, `pnpm dev:api`, DB 세 개 설명)
- [ ] 기억 `tech-stack-decisions.md`에서 Better Auth를 지우고 "로그인 없음(2026-11-30 결정)"을 적는다
- [ ] `pnpm test && pnpm lint && pnpm build`, 커밋 `docs: 로그인 없는 집 서버로 규칙·문서 정리`
