# 백엔드 2단계: 장부 API 설계

> 작성일: 2026-11-30 · 대상: `packages/shared`, `apps/api`, `apps/web`(저장소 코드 이동만) · 사용자가 "묻지 말고 단계를 이어서 진행"을 맡겨, 결정은 만드는 사람이 하고 여기 적는다.

## 1. 왜
1단계로 서버 뼈대와 분류 API가 생겼다. 이제 내역·반복·분배·분류 삭제를 서버에 두고, 여러 기기가 바뀐 것을 바로 알 수 있게(SSE) 한다. 3단계에서 화면이 서버를 쓰게 바꾸면 PC·폰이 같은 장부를 본다.

## 2. 목표와 범위
**목표**
- 지금 화면이 브라우저 저장소로 하는 모든 장부 작업을 같은 의미로 서버 API에서 할 수 있다.
- 서버와 화면이 같은 장부 규칙 코드를 쓴다(따로 짜서 어긋나지 않게).
- 바꾸는 요청이 성공하면 연결된 기기에 SSE로 알린다. 반복 회차는 서버가 날짜가 되면 스스로 채운다.

**하지 않는 것**
- 화면을 서버에 연결하기, 이 기기 기록 가져오기, 실사용 Docker 구성 — 3단계.
- 새 기능(휴지통 화면, 붙여넣기 등). 동작은 지금 화면과 같게 둔다.

**실패로 보는 것**
- 같은 요청이 화면(브라우저 저장소)과 서버에서 다른 결과를 내는 것.
- 두 기기가 동시에 바꿔서 장부가 깨지는 것(반복 회차 중복, 분류를 지웠는데 내역이 남는 것 등).
- 1단계 분류 API 동작이 바뀌는 것(1단계 테스트는 그대로 통과해야 한다).

## 3. 고려한 방식
| 방식 | 장점 | 단점 |
|---|---|---|
| A. 서버에서 SQL로 새로 짜기 | 큰 데이터에 효율적 | 반복 '이 내역만/이후 모두', 분류 삭제 옮기기, 분배 같은 규칙을 다시 짜야 해 어긋나기 쉬움 |
| **B. 장부 규칙 코드를 공통 패키지로 옮기고, 저장만 바꾸기** (선택) | 지금 테스트 859줄을 그대로 옮겨 같은 동작을 보장. 화면·서버가 같은 코드 | 요청마다 장부 전체를 읽고 바뀐 줄만 쓴다(두 사람 장부라 충분히 작음) |
| C. 장부 전체를 JSON 한 칸에 저장 | 가장 쉬움 | DB 표 설계·마이그레이션 규칙과 어긋나고, 1단계 분류 표와도 맞지 않음 |

B를 고른 이유: 이 장부는 집에서 두 사람이 쓰는 것이라 내역이 몇 년 쌓여도 수만 건이다. 요청마다 전체를 읽어도 집 와이파이에서 충분히 빠르고, 대신 동작이 화면과 한 줄도 다르지 않게 된다. 데이터가 커지면 읽기만 SQL로 바꾸면 된다.

## 4. 정한 것
### 공통 패키지의 장부 코어
- `apps/web/src/lib`의 순수 함수(`date`, `money`, `recurring`, `korean`, `allocation`, `ledger`)와 `apps/web/src/data`의 타입·기본 분류·`localLedger`의 규칙 부분을 `packages/shared/src/ledger/`로 옮긴다. 하위 경로 `@gagyeboo/shared/ledger`로 내보낸다(zod·Drizzle을 끌어오지 않아 화면 번들이 가볍다).
- 장부 코어는 저장소를 모른다: `createLedger(store, { now, newId })`. `store`는 `load(): Promise<LedgerState>`와 `save(state): Promise<void>` 두 함수다. 지금 `localLedger`의 모든 함수(분류, 내역, 반복, 분배)를 그대로 옮기고 `load`/`save`만 `await`로 바꾼다.
- `LedgerError`에 종류를 단다: `invalid`(400), `not_found`(404), `conflict`(409). `없는 …`은 not_found, `이미 있는 분류예요.`는 conflict, 나머지는 invalid.
- 기본 분류는 1단계의 `DEFAULT_CATEGORIES`를 쓰고, id는 `newId()`로 만든다(화면은 지금처럼 `expense-1` 같은 id를 계속 써도 되게 `localStorage` 저장소 쪽에서 처리).
- `localLedger.test.ts`의 규칙 테스트를 공통 패키지로 옮겨(메모리 저장소로) 그대로 통과시킨다. 브라우저 저장소 고유의 테스트(옛 데이터 고치기, 깨진 데이터 보관, 저장 공간 부족)는 화면에 남긴다.
- 화면은 `localStorage` 저장소 + 장부 코어로 지금과 똑같이 동작한다(3단계 전까지). 화면 import는 `@gagyeboo/shared/ledger`로 바꾼다. Vite·Vitest는 공통 패키지 `src`를 바로 읽는다(`exports`에 `source` 조건, 화면 설정에 `resolve.conditions`).

### 서버 저장소
- 표: 1단계 `categories`에 더해
  - `transactions`: `id`(uuid), `type`, `amount`(integer), `date`(date), `category_id`(→categories), `payment_method`, `memo`, `recurring_rule_id`(→recurring_rules, null 가능), `occurrence_date`(date, null 가능), `created_at`, `updated_at`, `deleted_at`(timestamptz). (`recurring_rule_id`, `occurrence_date`) 유니크.
  - `recurring_rules`: `id`, `frequency`(`monthly`/`yearly`), `anchor_date`(date), `end_month`(text `YYYY-MM`, null 가능), `created_at`, `updated_at`.
  - `recurring_rule_values`: `rule_id`(→recurring_rules, 지우면 같이), `from`(date), `type`, `amount`, `category_id`(→categories), `payment_method`, `memo`. 기본키(`rule_id`, `from`). 반복 항목의 '이후 모두' 이력.
  - `allocations`: `from_month`(text `YYYY-MM`, 기본키), `groups`(jsonb: 항목 id·이름·계획 금액·묶은 분류 id). 그 달부터 적용되는 분배 한 벌이라 문서 한 칸으로 둔다.
- `DbLedgerStore`: 요청마다 DB 트랜잭션을 열고 전역 잠금(`pg_advisory_xact_lock`)을 잡은 뒤, `load`로 모든 표를 장부 모양으로 읽고, `save`로 읽을 때와 달라진 줄만 넣기·고치기·지우기 한다. 두 기기의 요청은 한 줄로 세워져 동시에 바뀌어도 깨지지 않는다.
- 분류 API(1단계)도 장부 코어로 옮긴다. 응답·문구·상태 코드는 그대로(1단계 테스트 통과).
- "오늘"은 서버의 `Asia/Seoul` 날짜. 테스트에서 바꿀 수 있게 시계(`Clock`)를 주입한다.

### API
| 경로 | 장부 코어 함수 |
|---|---|
| `GET /api/entries?month=YYYY-MM` | 반복 채우기 후 `listMonthEntries(month, today)` |
| `POST /api/transactions`, `PATCH /api/transactions/:id`, `DELETE /api/transactions/:id` | `createTransaction`, `updateTransaction`, `deleteTransaction`(휴지통) |
| `GET /api/category-usage`, `GET /api/payment-methods` | `categoryUsage`, `paymentMethods` |
| `GET /api/categories/:id/references`, `DELETE /api/categories/:id?moveTo=` | `categoryReferences`, `deleteCategory` |
| `GET /api/recurring-rules`, `POST /api/recurring-rules` | `listRecurringRules`, `createRecurringRule` |
| `PATCH /api/recurring-rules/:id`, `POST /api/recurring-rules/:id/end`, `DELETE /api/recurring-rules/:id` | `updateRule`, `endRule`, `removeRule` |
| `PUT /api/recurring-rules/:id/occurrences/:date` | `saveOccurrence`('이 내역만') |
| `PUT /api/recurring-rules/:id/from/:date` | `updateFromOccurrence`('이후 모두') |
| `GET /api/recurring-rules/:id/occurrences/:date/delete-preview`, `DELETE /api/recurring-rules/:id/occurrences/:date` | `previewDeleteFrom`, `deleteFromOccurrence` |
| `GET /api/allocations/:month`, `POST /api/allocations/start`, `PUT /api/allocations` | `allocationFor`, `startAllocation`, `saveAllocation` |
| `GET /api/events` | SSE |

- 요청 본문은 공통 패키지 zod 스키마로 검증하고(모양만), 의미 검증(분류가 있는지 등)은 장부 코어가 한다.
- 응답 모양은 지금 화면 타입(`Transaction`, `MonthEntry`, `RecurringRule` 등)과 같다.

### 반복 채우기와 SSE
- 반복 회차 채우기: 서버가 켜질 때, 매일 0시(Asia/Seoul, `@nestjs/schedule`), 그리고 `GET /api/entries` 때. 같은 회차는 유니크 제약과 코어의 확인으로 한 번만.
- SSE `GET /api/events`: 바꾸는 요청(POST·PATCH·PUT·DELETE)이 성공하면 `{ type: 'changed' }`를 보낸다. 반복 채우기로 새 회차가 생겨도 보낸다. 30초마다 빈 주석으로 연결을 유지한다. 화면은 받으면 장부 쿼리를 다시 부른다(3단계).

### 문서
- `.claude/rules/recurring.md`를 지금 동작으로 고친다: 회차는 `anchor_date`에서 계산(말일 보정), '이 내역만/이후 모두' 이력, 지운 회차는 다시 만들지 않음, 금액 변동·확인 필요·`next_run_date`·작성자 없음.
- `docs/features.md` 5장 데이터 모델을 실제 표로, README '지금 되는 것'에 서버 API.

## 5. 만드는 사람에게 맡기는 것
- 파일·모듈 구성, 장부 코어를 옮길 때의 세부 분할
- 달라진 줄을 찾는 방법(줄 단위 비교 등)
- 화면 쪽 `localStorage` 저장소가 기존 데이터 형식을 그대로 읽게 하는 방법
