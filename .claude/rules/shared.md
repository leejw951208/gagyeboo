---
paths:
  - "packages/shared/**"
---
# 공통 패키지 (packages/shared)

- web과 api가 함께 쓰는 계약이다. 여기를 바꾸면 두 앱 모두 타입 검사를 통과하는지 확인한다.
- 요청·응답 검증용 zod 스키마는 `drizzle-zod`로 DB 스키마에서 만들고, 필요한 만큼만 좁히거나 넓힌다. 같은 형태를 손으로 다시 정의하지 않는다.
- DB 표 정의(Drizzle)도 여기 둔다. `drizzle-orm/pg-core`만 쓰고 DB 접속 코드는 두지 않는다.
- 브라우저와 Node 양쪽에서 돌아야 한다. Node 전용 모듈(`fs`, `crypto` 등)이나 NestJS·React 의존성을 넣지 않는다.
- 금액은 원 단위 정수, 날짜는 `YYYY-MM-DD` 문자열로 주고받는다.
