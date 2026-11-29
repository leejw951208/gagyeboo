# 분류 관리 줄 안에서 고치기 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 분류 관리 목록의 각 줄에서 연필 아이콘으로 바로 고치고(다시 누르면 닫힘), 휴지통 아이콘으로 바로 지운다. 숨기기 기능은 없앤다.

**Architecture:** 저장소와 타입에서 `hidden`을 지우고, 불러올 때 예전 데이터의 `hidden`을 걷어 낸다. 분류 관리 화면은 한 줄 구조(이름 또는 입력칸, 연필, 휴지통)로 다시 짜고, 선만 있는 SVG 아이콘 컴포넌트를 더한다.

**Tech Stack:** React 19, TanStack Query 5, Vitest

**Spec:** `docs/superpowers/specs/2026-11-29-category-inline-edit-design.md`

## Global Constraints

- 아이콘은 채우지 않고 선만 쓴다(`fill="none"`, `stroke="currentColor"`). 연필·저장은 `--ink-soft`, 휴지통은 `--danger`.
- 마지막 분류를 지우려 하면 문구는 정확히 `분류가 하나는 있어야 해요.`
- 합계 제외 칩을 저장된 값과 다르게 바꾸면 줄 밑에 `저장하면 지난 달 합계도 바뀌어요.`
- 아래로 펼쳐지는 고치기 영역은 없다. 줄 밑에 붙는 것은 삭제 확인, 위 안내 문구, 오류뿐이다.
- `LedgerState`는 버전 1 그대로 둔다. 옛 앱 버전은 없는 `hidden`을 '보임'으로 읽는다.
- 브랜치는 `feat/category-inline-edit`.

## Review Focus

1. 예전에 숨긴 분류(`hidden: true`)가 있는 데이터를 열면 그 분류가 보이고, 다음 저장 뒤 저장소에 `hidden`이 남지 않아야 한다(옛 앱 버전이 다시 숨기지 않게). → Task 1 테스트
2. 유형마다 마지막 분류는 지울 수 없고 문구가 정확해야 한다(예전 문구 '보이는 분류가…'가 남으면 안 됨). → Task 1 테스트
3. 연필로 닫으면 고치던 이름과 칩이 버려지고, 다시 열면 저장된 값이 보여야 한다. → Task 2 Step 3
4. 수입 분류에는 합계 제외 칩이 없어야 한다. → Task 2 Step 3
5. 320 폭에서 20자 이름이 보기 줄에서는 말줄임, 고치는 줄에서는 가로로 넘치지 않아야 한다. → Task 2 Step 3
6. 이미 있는 이름으로 저장하면 그 줄 밑에 오류가 나오고 고치는 상태가 유지돼야 한다. → Task 2 Step 3

---

### Task 1: 저장소에서 숨기기 없애기

**Files:** `apps/web/src/data/types.ts`, `apps/web/src/data/defaultCategories.ts`, `apps/web/src/data/localLedger.ts`, `apps/web/src/components/EntrySheet.tsx`, `apps/web/src/components/CategoryManager.tsx`(컴파일되게 숨기기 경로만 걷어 냄), Test: `apps/web/src/data/localLedger.test.ts`

**Interfaces:**
- Produces: `Category`에 `hidden` 없음. `CategoryPatch = Partial<Pick<Category, 'name' | 'excludeFromTotal'>>`
- `deleteCategory`가 같은 유형에 다른 분류가 없으면 `분류가 하나는 있어야 해요.`를 던진다

- [ ] **Step 1: 테스트 고치기와 실패하는 테스트**
  - 지움: `숨긴 분류와 이름이 겹치면…`, `유형마다 보이는 분류를 하나는 남긴다`, `반복을 만든 뒤 분류를 숨겨도…`
  - `분류 이름을 바꾸거나 숨겨도…` → `분류 이름을 바꿔도 그 분류의 내역은 그대로 남는다`. 숨기는 줄과 `hidden: true`를 빼고, 마지막 단언은 `rejects.toThrow('이미 있는 분류')`
  - 112행 테스트의 `hidden: false` 기대값을 뺀다
  - `분류 삭제`의 `숨긴 분류는 지울 수 있고…` → 아래로 바꾼다

```ts
it('유형마다 마지막 분류는 못 지운다', async () => {
  for (const id of ['income-2', 'income-3', 'income-4']) await ledger.deleteCategory(id, null)
  await expect(ledger.deleteCategory('income-1', null)).rejects.toThrow(/^분류가 하나는 있어야 해요\.$/)
})
```

  - `반복` describe에 추가:

```ts
it('예전에 숨긴 분류는 보이게 읽고, 저장할 때 숨김 칸을 지운다', async () => {
  const categories = defaultCategories().map((c) => (c.id === 'expense-10' ? { ...c, hidden: true } : c))
  storage.setItem(STORAGE_KEY, JSON.stringify({ version: 1, categories, transactions: [] }))
  const ledger = make()
  const read = (await ledger.listCategories()).find((c) => c.id === 'expense-10')
  expect(read).toBeDefined()
  expect(read).not.toHaveProperty('hidden')
  await ledger.createTransaction(lunch)
  const raw = JSON.parse(storage.getItem(STORAGE_KEY)!)
  expect(raw.categories.some((c: object) => 'hidden' in c)).toBe(false)
})
```

- [ ] **Step 2:** `pnpm --filter web exec vitest run src/data/localLedger.test.ts` → 새 두 테스트 FAIL
- [ ] **Step 3: 구현**
  - `normalize`가 `categories`에서 `hidden`을 걷어 낸다
  - `createCategory`·`validateCategoryName`·`updateCategory`·`deleteCategory`에서 숨김 처리를 지운다. `deleteCategory`는 같은 유형 다른 분류 유무로 판단
  - `EntrySheet` 분류 칩 필터에서 숨김 조건을 지운다
  - `CategoryManager`: 숨기기 버튼, 숨긴 줄 분기, 삭제 대상의 `!c.hidden`을 지우고 마지막 분류 문구를 `분류가 하나는 있어야 해요.`로 바꾼다(화면 재구성은 Task 2)
- [ ] **Step 4:** `pnpm test && pnpm lint && pnpm build` → 모두 통과
- [ ] **Step 5:** 커밋 `refactor: 분류 숨기기 기능을 없앰`

### Task 2: 분류 관리 줄 안에서 고치기·지우기

**Files:** Create `apps/web/src/components/icons.tsx`, Modify `apps/web/src/components/CategoryManager.tsx`, `apps/web/src/styles.css`

**Interfaces:**
- `PencilIcon`, `TrashIcon`, `CheckIcon`: props 없음, 24 viewBox 20px, `aria-hidden="true"`, 선 굵기 1.75, 둥근 끝

- 한 줄 구조. 연필 버튼이 같은 DOM 자리에 남아 열고 닫아도 포커스가 유지되게 한다.
  - 보기: `이름` `[합계 제외]` · 연필(`aria-label="{이름} 수정"`, `aria-expanded=false`) · 휴지통(`aria-label="{이름} 삭제"`, `aria-expanded`=삭제 확인 열림)
  - 고치기: `<form id>` 안에 입력칸(`aria-label="{이름} 새 이름"`)과 지출만 `합계 제외` 토글(`aria-pressed`) · 저장 아이콘 버튼(`type="submit"`, `form` 속성, `aria-label="저장"`) · 연필(`aria-expanded=true`). 휴지통은 감춘다
- 연필: 열려 있으면 닫고(초안 버림), 아니면 그 줄을 연다(삭제 확인과 다른 줄은 닫음). 입력칸 Escape도 닫기
- 저장: 지출은 `{ name, excludeFromTotal }`, 수입은 `{ name }`. 성공하면 그 줄 연필로 포커스를 옮기고 닫는다. 실패하면 줄 밑 `.inline-error`, 열린 채 유지
- 휴지통: 다시 누르면 닫힘. 삭제 확인 패널은 지금 그대로 줄 밑
- CSS: `.icon-button`(40×40, 배경 없음, `--ink-soft`, 눌린 상태는 `--surface` 배경), `.icon-button-danger`(`--danger`), 이름 말줄임, 고치는 줄 입력칸은 `.category-add-row input`과 같은 모양, 칩 토글은 기존 칩의 선택 모양을 따른다. `.category-item-editing`·`.category-edit-options`·`.category-hint`·`[data-hidden]` 규칙은 지운다(`.switch`는 반복 화면이 써서 남김)

- [ ] **Step 1:** 구현
- [ ] **Step 2:** `pnpm lint && pnpm build`
- [ ] **Step 3: 화면 확인** (`agent-browser`, 390·320·1440)
  - 각 줄에 연필·휴지통이 보이고 휴지통만 빨간 선인지
  - 연필 → 그 자리 입력칸, 다시 연필 → 닫힘, 다시 열면 저장된 이름·칩
  - 이름을 바꾸고 Enter로 저장, 칩을 바꾸면 안내 문구, 저장 뒤 '합계 제외' 표시 변화
  - 수입 탭에는 칩이 없는지
  - 이미 있는 이름 → 줄 밑 오류, 열린 채
  - 휴지통 → 삭제 확인, 다시 누르면 닫힘, '외식' 옮기고 삭제
  - 320 폭에서 20자 이름의 보기·고치기 줄이 넘치지 않는지
- [ ] **Step 4:** 커밋 `feat: 분류 관리 목록에서 바로 고치고 지우기`

### Task 3: 문서

- [ ] `docs/features.md` 2.5 줄: `숨기기`를 빼고 비고를 현재 상태(추가·이름 변경·합계 제외·삭제 완료, 순서 변경은 아직)로 고친다. 3장 표에 `| 분류 숨기기 | 삭제(내역은 다른 분류로 옮김)로 대신하기로 결정 |`을 더한다
- [ ] README '분류 관리' 줄에서 `숨기기·다시 보이기, `를 지운다
- [ ] `pnpm test && pnpm lint && pnpm build`, 커밋 `docs: 분류 숨기기를 빼고 줄 안에서 고치기 반영`
