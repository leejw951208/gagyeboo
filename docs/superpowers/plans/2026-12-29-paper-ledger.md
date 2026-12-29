# 종이 장부 디자인 구현 계획

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task.

**Goal:** 앱 화면을 확정한 A안(종이 장부) 모양과 새 이름으로 바꾼다.

**Architecture:** 데이터와 API는 그대로 두고 화면 문구·컴포넌트·CSS를 고친다. 공통 패키지는 이름표, 화면용 몫 순서, 표시 글자 규칙만 바꾼다. `styles.css`는 변수와 해당 부분을 고친다.

**Tech Stack:** React 19, Vite, Vitest, NestJS(Jest), @fontsource

**Spec:** `docs/superpowers/specs/2026-12-29-paper-ledger-design.md`

## Global Constraints
- 이름·색·글꼴 값은 설계 문서 2.1·2.2의 표 그대로 쓴다.
- DB 표·마이그레이션·API 주소·`localStorage` 키·`OWNERS` 순서는 바꾸지 않는다.
- 금액 계산은 바꾸지 않는다. 커밋 메시지는 한국어, AI 문구 없음.
- 의존성은 `@fontsource/gowun-batang`·`@fontsource/ibm-plex-sans-kr` 6.0.0을 더하고 `pretendard`를 빼는 것만 한다.

## Review Focus
- 이모지가 저장된 카테고리 → 기본 글자로 보인다(작업 2)
- 이름을 바꿔 고른 글자가 이름에 없게 된 카테고리 → 기본 글자로 돌아간다(작업 2)
- 이모지가 든 옛 기록 옮기기 → 거절되지 않는다(작업 2)
- 하루에 수입·예정·합계에 안 넣는 지출이 섞인 날 → 일별 '계'와 합계에서 빠진다(작업 4)
- 가맹점·메모가 모두 없는 내역 → 카테고리 이름이 적요에 보인다(작업 4)

## 작업
### 1. 이름과 누구 몫 순서
- 파일: `apps/web/src/**`, `packages/shared/src/**`의 화면·오류 문구와 테스트, `docs/features.md`, `CLAUDE.md`, `README.md`
- 만드는 것: `OWNER_DISPLAY_ORDER: readonly Owner[] = ['shared','jinwoo','iseo']`(owner.ts). `OwnerPicker`·`EntryFilterBar`·`ownerTotals`가 쓴다
- [ ] 테스트의 기대 문구와 몫 순서를 새 이름으로 고치고 실패를 확인한다
- [ ] 문구를 바꾸고 전체 테스트를 통과시킨 뒤 커밋한다

### 2. 글자 도장
- 파일: `packages/shared/src/ledger/{categoryStyle,core}.ts`, `categories.ts`, `CategoryBadge`·`CategoryManager`·`EntrySheet`·`PasteSheet`
- 만드는 것: `categoryLetters(name): string[]`(이름의 글자, 공백·기호·중복 제외), `categoryStyle(category): { letter, color }`
- [ ] 테스트: 식비→식, 교육→육, 저장된 이모지→기본 글자, 이름에 없는 글자→기본 글자, 이름에 없는 글자 저장은 거절, 이모지가 든 가져오기는 null
- [ ] 구현, 테스트 통과, 커밋

### 3. 색·글꼴·공통 모양·아이콘
- 파일: `apps/web/package.json`, `main.tsx`, `styles.css`, `vite.config.ts`, `index.html`, `public/*`, `MagicSparkles.tsx`(삭제)
- [ ] 구현, 빌드 결과에 글꼴 파일이 들어 있고 외부 글꼴 주소가 없는지 확인, 커밋

### 4. 목록을 한 표로
- 파일: `TransactionList.tsx`, `TransactionRow.tsx`, `lib/ledgerRows.ts`(+ 테스트), `TransactionCalendar.tsx`
- 만드는 것: `entryNote(entry, categoryName): string`, `listTotals(entries, categories): { count, income, expense }`
- [ ] 테스트(Review Focus의 두 줄 포함) 실패 확인 → 구현 → 통과 → 커밋

### 5. 휴대폰 틀과 PC 틀
- 파일: `App.tsx`, `MonthNav.tsx`, `MonthSummary.tsx`, `MenuSheet.tsx`(새로), `icons.tsx`, `styles.css`
- [ ] 구현, 390px·1320px 화면 확인, 커밋

### 6. 달력·예산·통계와 나머지 창
- [ ] 초안의 화면과 하나씩 견줘 고치고, 테스트·린트·빌드와 옛 이름 검색을 통과시킨 뒤 커밋한다
