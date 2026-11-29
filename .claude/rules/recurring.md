---
paths:
  - "apps/api/src/recurring/**"
---
# 반복 거래

- 스케줄러는 `@nestjs/schedule`로 `Asia/Seoul` 기준에 맞춰 돈다. 서버는 1대라고 가정한다.
- 같은 회차는 두 번 만들지 않는다. (`recurring_rule_id`, `occurrence_date`) 유니크 제약에 기대고, 충돌하면 건너뛴다.
- 서버가 멈췄던 동안 놓친 회차는 다음 실행 때 `next_run_date`부터 오늘까지 채운다.
- 그달에 없는 날짜(예: 31일)는 그달 말일에 만든다.
- 반복 항목을 수정·중지·삭제해도 이미 만들어진 거래는 바꾸지 않는다.
- `amount_varies`가 켜진 항목은 지난 금액으로 거래를 만들고 `needs_confirm`을 켠다.
- 자동으로 만든 거래의 `source`는 `recurring`, 작성자는 반복 항목을 등록한 사람으로 한다.
