-- 쓰던 장부의 공용 몫 자동 기록 지출은 지금까지 모두 고정비로 셌다. 표시를 켜 두어 예산·통계 숫자가 바뀌지 않게 한다.
-- 고정비가 아닌 것(할부 등)은 자동 기록 화면에서 끈다
UPDATE "recurring_rules" AS r
SET "fixed_cost" = true
WHERE EXISTS (
  SELECT 1 FROM "recurring_rule_values" AS v
  WHERE v."rule_id" = r."id" AND v."type" = 'expense' AND v."owner" = 'shared'
);
