---
paths:
  - "packages/shared/src/db/schema/**"
  - "apps/api/src/db/migrations/**"
  - "apps/api/drizzle.config.ts"
---
# 마이그레이션

- 스키마 변경은 `packages/shared/src/db/schema/*.ts`를 고친 뒤 `drizzle-kit generate`(패키지 스크립트 `db:generate`)로 SQL 파일을 만든다. 생성된 SQL과 `meta/` 스냅샷·저널은 손으로 수정하지 않는다.
- 적용은 `drizzle-kit migrate`(`db:migrate`)로만 한다. `drizzle-kit push`는 쓰지 않는다.
- 마이그레이션 파일은 커밋한다. 이미 커밋된 마이그레이션은 고치지 않고 새 마이그레이션을 추가한다.
- 금액 컬럼은 `integer`(원 단위), 거래일 컬럼은 `date`로 만든다. 시각이 필요한 컬럼(`created_at` 등)만 `timestamp with time zone`을 쓴다.
- 표를 더하면 `packages/shared/src/db/schema/index.ts`의 `tables`에도 더한다(서버의 Drizzle 연결이 쓴다).
- 반복 거래 중복을 막는 (`recurring_rule_id`, `occurrence_date`) 유니크 제약은 없애지 않는다.
- 스키마를 바꾸면 같은 패키지에서 `drizzle-zod`로 만드는 검증 스키마가 맞는지 같이 확인한다.
