# 분류 삭제 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 분류 관리에서 분류를 지운다. 내역·반복 항목이 있으면 같은 유형의 다른 분류로 옮긴 뒤 지운다.

**Architecture:** 저장소에 `categoryReferences`와 `deleteCategory`를 더하고, 분류 관리 화면의 펼친 행과 숨긴 행에 삭제 패널을 붙인다.

**Tech Stack:** React 19, TanStack Query 5, Vitest

**Spec:** `docs/superpowers/specs/2026-11-29-category-delete-design.md`

## Global Constraints

- 지울 때 그 분류를 가리키는 데이터가 남으면 안 된다. 내역(휴지통 포함)과 반복 항목 `values` 모두다.
- 유형마다 보이는 분류 하나는 남긴다. 문구는 `보이는 분류가 하나는 있어야 해요.`다.
- 옮긴 내역의 `updatedAt`은 바꾸지 않는다(결제수단 추천 순서 유지).
- 브랜치는 `fix/recurring-polish`를 그대로 쓴다(사용자가 같은 PR로 묶기로 함).

## Review Focus

1. 숨긴 분류를 지울 때 보이는 분류 수가 줄지 않으므로 막지 않아야 한다. → Task 1 테스트
2. 휴지통의 내역도 옮겨서, 나중에 되살려도 없는 분류를 가리키지 않아야 한다. → Task 1 테스트
3. 반복 항목의 옛 이력(`values` 앞쪽)까지 옮겨서, 지난 회차를 채울 때 없는 분류가 쓰이지 않아야 한다. → Task 1 테스트
4. 옮길 분류 칩에 지울 분류 자신이나 다른 유형 분류가 나오지 않아야 한다. → Task 2 Step 3

---

### Task 1: 저장소

**Files:** `apps/web/src/data/localLedger.ts`, `apps/web/src/data/types.ts`, `apps/web/src/data/queries.ts`, Test: `apps/web/src/data/localLedger.test.ts`

**Interfaces:**
- `interface CategoryReferences { transactions: number; rules: number }`: 살아 있는 내역 수, 이력 어디에든 그 분류를 쓰는 반복 항목 수
- `categoryReferences(id: string): Promise<CategoryReferences>`
- `deleteCategory(id: string, moveTo: string | null): Promise<void>`
- 훅: `useCategoryReferences(id: string, enabled: boolean)`, `useDeleteCategory()`(입력 `{ id, moveTo }`)

| 경우 | 문구 |
|---|---|
| 없는 id | `없는 분류입니다.` |
| 참조가 있는데 `moveTo === null` | `옮길 분류를 고르세요.` |
| `moveTo`가 없거나, 다른 유형이거나, 자기 자신 | `같은 유형의 다른 분류를 고르세요.` |
| 지우면 그 유형에 보이는 분류가 없어짐 | `보이는 분류가 하나는 있어야 해요.` |

참조 판정에는 휴지통 내역도 들어간다. 다만 `categoryReferences.transactions`는 살아 있는 것만 센다.

- [ ] **Step 1: 실패하는 테스트**

```ts
it('내역이 없는 분류는 바로 지운다', async () => {
  await ledger.deleteCategory('expense-10', null) // 교육
  expect((await ledger.listCategories()).some((c) => c.id === 'expense-10')).toBe(false)
})
it('내역·휴지통·반복 이력을 모두 옮기고 지운다', async () => {
  const kept = await ledger.createTransaction({ ...lunch, categoryId: 'expense-2' })
  const trashed = await ledger.createTransaction({ ...lunch, categoryId: 'expense-2' })
  await ledger.deleteTransaction(trashed.id)
  const rule = await ledger.createRecurringRule({ frequency: 'monthly', endMonth: null, transaction: { ...lunch, categoryId: 'expense-2', date: '2026-10-28' } }, '2026-11-29')
  await ledger.updateFromOccurrence(rule.id, '2026-12-28', { ...content, categoryId: 'expense-1' })
  expect(await ledger.categoryReferences('expense-2')).toEqual({ transactions: 3, rules: 1 }) // kept + 반복 10·11월
  await expect(ledger.deleteCategory('expense-2', null)).rejects.toThrow('옮길 분류를 고르세요')
  await expect(ledger.deleteCategory('expense-2', 'income-1')).rejects.toThrow('같은 유형의 다른 분류')
  await expect(ledger.deleteCategory('expense-2', 'expense-2')).rejects.toThrow('같은 유형의 다른 분류')
  await ledger.deleteCategory('expense-2', 'expense-13') // 기타
  const raw = JSON.parse(storage.getItem(STORAGE_KEY)!)
  expect(raw.transactions.every((t) => t.categoryId !== 'expense-2')).toBe(true)
  expect(raw.recurringRules[0].values.map((v) => v.categoryId)).toEqual(['expense-13', 'expense-1'])
  expect(raw.transactions.find((t) => t.id === kept.id).updatedAt).toBe(kept.updatedAt)
})
it('숨긴 분류는 지울 수 있고, 보이는 마지막 분류는 못 지운다', async () => {
  for (const id of ['income-2', 'income-3', 'income-4']) await ledger.updateCategory(id, { hidden: true })
  await ledger.deleteCategory('income-2', null)
  await expect(ledger.deleteCategory('income-1', null)).rejects.toThrow('보이는 분류가 하나는')
})
it('지운 분류 이름은 다시 만들 수 있다', async () => {
  await ledger.deleteCategory('expense-10', null)
  await expect(ledger.createCategory({ type: 'expense', name: '교육' })).resolves.toBeTruthy()
})
```

- [ ] **Step 2:** `pnpm --filter web exec vitest run src/data/localLedger.test.ts` → FAIL
- [ ] **Step 3:** 구현과 훅 추가
- [ ] **Step 4:** PASS, `pnpm test && pnpm build`
- [ ] **Step 5:** 커밋 `feat: 분류 삭제(내역은 다른 분류로 옮김) 저장소 함수`

### Task 2: 분류 관리 화면

**Files:** `apps/web/src/components/CategoryManager.tsx`, `apps/web/src/styles.css`

- 펼친 행의 `숨기기` 옆, 숨긴 행의 `다시 보이기` 옆에 `삭제`(빨강 글자 버튼)를 둔다. 누르면 그 행 안에 `.category-delete` 패널이 열린다(한 번에 한 행).
- 참조를 불러오는 동안은 패널에 아무것도 보이지 않는다.
- 참조 0: `이 분류를 지울까요?` + `삭제`(빨강) `취소`
- 참조 있음:
  - 문구 `이 분류의 내역 {N}건(반복 항목 {M}개 포함)을 어느 분류로 옮길까요?`. M이 0이면 괄호를 빼고, N이 0이면 `반복 항목 {M}개를 어느 분류로 옮길까요?`로 쓴다.
  - 같은 유형, 숨기지 않음, 자기 아닌 분류 칩(라디오, 기본 '기타' 이름, 없으면 첫 칩)
  - 합계 제외 차이 경고(스펙 문구)
  - `옮기고 삭제`(빨강) `취소`
- 오류는 그 행의 `.inline-error`로 보여 준다.

- [ ] **Step 1:** 구현
- [ ] **Step 2:** `pnpm lint && pnpm build`
- [ ] **Step 3: 화면 확인** (390, 1440)
  - 내역 없는 '교육'을 지우면 바로 사라지는지
  - '외식' 내역 2건이 있을 때 패널 문구와 칩 목록을 본다. 외식 자신과 수입 분류는 없어야 한다.
  - '기타'로 옮기고 지우면 내역 목록에 '기타'로 보이는지
  - '저축'(합계 제외)을 '기타'로 옮기려 하면 '늘어나요' 경고가 나오는지
  - 수입의 마지막 보이는 분류를 지우면 오류가 나오는지
- [ ] **Step 4:** 커밋 `feat: 분류 관리 화면에서 분류 삭제`

### Task 3: 문서

- [ ] `docs/features.md` 2.5 `추가, 이름 변경, 순서 변경, 숨기기 ★` 줄 비고에 `· 삭제(내역·반복 항목은 같은 유형의 다른 분류로 옮김)`를 덧붙인다.
- [ ] README '분류 관리' 줄에 `, 삭제(내역은 다른 분류로 옮김)`를 넣는다. `(분류는 지우지 않고 숨김)`은 지운다.
- [ ] `pnpm test && pnpm lint && pnpm build`, 커밋 `docs: 분류 삭제 범위 반영`
