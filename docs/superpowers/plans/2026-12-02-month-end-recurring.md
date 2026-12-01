# 매월 말일 반복 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 반복 주기에 '매월 말일'을 더한다.
**Architecture:** `recurring_rules.month_end` 열 + 장부 코어 회차 계산·검증 + API 본문 + 반복 칸 선택.
**Tech Stack:** 기존과 같음(drizzle-kit generate)
**Spec:** `docs/superpowers/specs/2026-12-02-month-end-recurring-design.md`

## Global Constraints
- 마이그레이션은 `db:generate`로 만들고 손대지 않는다. 기존 반복은 그대로(기본 false).
- 문구는 spec 그대로. 브랜치 `feat/month-end-recurring`.

## Review Focus
1. 11월 30일 시작 '매월 말일' → 12/31, 1/31, 2/28(윤년 2/29), 3/31
2. '매월 말일'을 매년과 함께 보내거나 첫 날짜가 말일이 아니면 거절, 내역·반복은 그대로
3. DB에 저장했다가 다시 불러와도 monthEnd가 남는다(실사용 서버 DbLedgerStore)
4. 옛 기록 가져오기에 monthEnd가 없어도 된다
5. 화면에서 '매월 말일'을 고르면 날짜가 그달 말일로 바뀌고, 날짜를 바꾸면 그 달 말일로 맞춰진다

---

### Task 1: 회차 계산·코어·DB·API
- [ ] 테스트 먼저: `recurring.test.ts`(말일 회차·라벨·isOccurrence), `core.test.ts`(만들기·검증·makeRecurring·가져오기), e2e(만들기 201 후 목록·DB 다시 읽기, 400 문구)
- [ ] 스키마 열 추가 → `pnpm --filter api db:generate` → 코어·store·api 스키마 → PASS
- [ ] 커밋 `feat: 매월 말일 반복(코어·DB·API)`

### Task 2: 화면
- [ ] 날짜 맞추기 도우미 테스트 먼저(`lastDayOfMonth`)
- [ ] 반복 칸 세 가지 선택, 날짜 맞추기, 안내 → 390·1440 확인 → 문서(features·recurring 규칙·README)
- [ ] 커밋 `feat: 반복 칸에 매월 말일 선택`
