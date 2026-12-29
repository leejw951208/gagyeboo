---
paths:
  - "apps/api/src/**"
---
# API (apps/api)

- 로그인이 없다. 집 와이파이 안에서만 쓰고, 들어온 기기를 모두 믿는다. 서버 하나에 장부 하나다.
- 모든 경로는 `/api` 아래에 둔다. POST는 본문이 없어도 `Content-Type: application/json`이어야 하고, 아니면 415다. 오류 응답은 `{ message }` 하나로, 화면이 그대로 보여 줄 한국어 문구를 담는다.
- 요청 검증은 `packages/shared`의 zod 스키마로 한다.
- 거래·카테고리·자동 기록·예산을 바꾸는 요청이 성공하면 연결된 모든 기기에 SSE로 변경 이벤트를 보낸다. 이벤트는 `{ type: 'changed' }` 하나뿐이고 무엇이 바뀌었는지는 담지 않는다. 클라이언트는 받으면 장부 쿼리를 모두 다시 불러온다. 서버가 자동 기록 회차를 채웠을 때도 보낸다.
- 장부를 바꾸지 않는 POST(`/api/transactions/lookup`)는 `@ReadOnly()`를 붙여 변경 알림을 보내지 않는다. 내역 고치기 본문에 `merchant`가 없으면 가맹점은 그대로 두고 `null`이면 지운다.
- 거래 삭제는 `deleted_at`을 채우는 방식(휴지통)으로 한다. 실제 삭제는 휴지통 비우기에서만 한다. 예외로 `updateRule`(`packages/shared/src/ledger/core.ts`)이 자동 기록의 종료 달을 늦추거나 없앨 때, 다시 열린 기간(이전 종료 달 이후~새 종료 달)에 있는 같은 자동 기록의 휴지통 회차를 실제로 지운다. 지운 회차를 다시 만들지 않는 규칙 때문에 그 자리가 영영 비지 않게 하려는 것이다.
- 월 집계는 거래일(`date`) 기준 1일~말일로 하고, `exclude_from_total` 카테고리는 지출 합계에서 뺀다.
- 서버 시간대는 `Asia/Seoul`을 기준으로 "오늘"과 "이번 달"을 계산한다.
- 장부를 다루는 요청(`/api/health`·`/api/events` 제외)마다 DB 트랜잭션 하나를 열고 전역 잠금(advisory lock) 안에서 장부 코어를 돌린다(`LedgerService.run`). 요청이 한 번에 하나씩만 장부를 바꾼다.
- 환경변수 `WEB_DIST`가 있으면 서버가 웹 빌드도 `/`에서 함께 내 주고, `/api`가 아닌 GET은 `index.html`로 돌려보낸다(SPA). 실사용 이미지(루트 `Dockerfile`)는 `RUN_MIGRATIONS=true`로 켜질 때 마이그레이션도 적용한다.
