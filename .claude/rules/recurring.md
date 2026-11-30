---
paths:
  - "packages/shared/src/ledger/**"
  - "apps/api/src/ledger/**"
---
# 반복 거래

- 회차는 저장하지 않고 `anchor_date`에서 계산한다. k번째 회차는 시작일에서 k개월(매년은 k년) 뒤이고, 그달에 없는 날짜(예: 31일)는 그달 말일로 맞춘다. 주기는 매월·매년뿐이다.
- 종료는 `end_month`(`YYYY-MM`) 선택이다. 있으면 그 달까지만 회차가 있다.
- '이후 모두'는 그 회차 날짜부터 적용되는 새 `recurring_rule_values` 줄을 쓴다(이력). 지난 회차의 내용은 바뀌지 않는다. '이 내역만'은 그 회차의 거래만 고친다.
- 회차를 지우면 그 회차부터 이후가 모두 지워지고 반복이 끝난다(`deleteFromOccurrence`). 지우기 전에 `previewDeleteFrom`으로 몇 건이 지워지는지 보여 준다.
- 같은 회차는 두 번 만들지 않는다. (`recurring_rule_id`, `occurrence_date`) 유니크 제약과 코어의 확인으로 지킨다. 휴지통에 있는 회차도 다시 만들지 않는다. 단 `updateRule`이 종료 달을 늦추거나 없앨 때는 다시 열린 기간의 휴지통 회차를 실제로 지워, 그 자리가 다시 채워질 수 있다.
- 반복 항목을 지워도(`removeRule`) 이미 만든 거래의 `recurring_rule_id`는 그대로 남는다. 외래 키를 걸지 않는다.
- 이미 적은 일반 내역을 반복으로 바꾸면(`makeRecurring`) 그 내역이 첫 회차가 된다(id 그대로, `occurrence_date` = 날짜). 지금 있는 반복의 회차는 바꿀 수 없고, 반복 항목이 지워져 연결만 남은 내역은 일반 내역으로 본다.
- 반복 내역에서 '반복 끄기'(`endRuleAfter`)는 그 회차와 오늘 중 늦은 날 다음 회차부터 끊는다. 기록된 내역(날짜가 오늘 이하)은 지우지 않는다.
- 서버는 켜질 때, 매일 0시(`Asia/Seoul`, `@nestjs/schedule`), `GET /api/entries` 때 날짜가 된 회차를 채운다. 서버가 멈췄던 동안 놓친 회차도 이때 채워진다. 서버는 1대라고 가정한다.
- 금액이 바뀌는 항목('확인 필요', `needs_confirm`), `next_run_date`, 작성자는 없다.
