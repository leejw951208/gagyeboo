-- 쓰던 장부에는 지금까지 화면에 고정돼 있던 두 사람을 넣는다. 내역·자동 기록·예산이 이 id를 쓰고 있다.
-- 새 장부(카테고리가 아직 없음)에는 넣지 않는다. 서버가 처음 읽을 때 기본 사람을 넣는다
INSERT INTO "people" ("id", "name", "sort_order")
SELECT v.id, v.name, v.sort_order
FROM (VALUES ('jinwoo', '진우', 0), ('iseo', '이서', 1)) AS v(id, name, sort_order)
WHERE EXISTS (SELECT 1 FROM "categories");
