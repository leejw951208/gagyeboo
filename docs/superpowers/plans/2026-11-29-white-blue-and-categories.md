# 흰 바탕·파란 포인트 화면과 분류 추가·관리 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** `apps/web`을 흰 바탕 + 짙은 파랑 + 프리텐다드로 바꾸고 다크 모드를 없앤다. 그리고 분류를 기록 화면에서 바로 추가하고, 분류 관리 화면에서 추가·이름 변경·숨기기·합계 제외를 할 수 있게 한다.

**Architecture:** 분류 쓰기는 기존 저장소(`localLedger.ts`)에 `createCategory`/`updateCategory`를 더하고, TanStack Query 훅으로 감싸서 화면에서 쓴다. 저장 형식(`LedgerState` version 1)은 그대로 둔다. 색은 `styles.css`의 `:root` 토큰을 바꾸고 다크 블록을 지운다. 분류 관리는 기록 시트와 같은 `<dialog>` 시트 컴포넌트를 새로 만든다.

**Tech Stack:** React 19, Vite 8, vite-plugin-pwa(workbox), TanStack Query 5, Vitest, oxlint, pnpm 12, npm `pretendard@1.3.9`

**Spec:** `docs/superpowers/specs/2026-11-29-white-blue-and-categories-design.md`

## Global Constraints

- 바탕 `#FFFFFF`, 포인트 `#1D4ED8`, 본문·지출 `#191F28`, 합계 카드 면 `#F1F5FE`. 다크 모드 없음(`color-scheme: light`만 씀).
- 글꼴은 `'Pretendard Variable'` 하나다. 명조체(Hahmlet)와 IBM Plex Sans KR은 없앤다. 금액은 `tabular-nums`로 쓴다.
- 빨강은 삭제 버튼, 마이너스 '남은 돈', 오류·저장 불가 안내에만 쓴다.
- `LedgerState` 모양과 `Category` 필드는 바꾸지 않는다. 저장 키 `gagyeboo:v1`도 그대로다.
- 분류는 지우지 않고 숨긴다. 순서 바꾸기는 이번에 만들지 않는다.
- 의존성은 `pnpm --filter web add/remove`로만 바꾼다. `pnpm-lock.yaml`은 손으로 고치지 않는다.
- 화면 문구, 문서, 주석은 한국어로 쓴다. 커밋은 `feat:`/`fix:`/`docs:`/`refactor:`/`test:`/`chore:` 뒤에 한국어로 쓴다.
- 화면을 바꾼 태스크는 `agent-browser`로 모바일 폭(390)과 PC 폭(1280 이상)에서 확인한다. 처음 쓰기 전에 `agent-browser skills get core`를 따르고, 세션 이름은 `agent-browser session id --scope worktree --prefix task`로 만든다.
- 개발 서버는 `pnpm dev`(http://localhost:5173)다. 확인 명령은 저장소 루트에서 `pnpm test`, `pnpm lint`, `pnpm build`를 쓴다.

## Review Focus

1. 기록 화면의 새 분류 이름칸에서 Enter를 누르면 분류만 추가돼야 한다. 바깥 기록 폼이 제출되거나 "금액을 입력하세요" 오류가 뜨면 안 되고, 적던 금액·메모는 남아야 한다. → Task 4 Step 4
2. 이름 중복 판정에 앞뒤 공백·숨긴 분류가 섞이는 경우. `" 커피 "`는 `"커피"`와 같은 이름이고, 숨긴 같은 이름이 있으면 다시 보이게 하라고 안내해야 한다. → Task 1 테스트
3. 유형의 마지막 보이는 분류를 숨기면 막아야 한다. 막히면 관리 화면에 오류가 보여야 한다. → Task 1 테스트, Task 5 Step 4
4. 이름을 바꾸거나 숨긴 분류가 붙은 과거 내역은 목록·월 합계·분류별 지출에 새 이름으로 그대로 보여야 한다. → Task 1 테스트, Task 5 Step 4
5. 20자 이름과 분류가 많을 때 320px 폭에서 칩·목록이 가로로 넘치지 않아야 한다. → Task 4 Step 4, Task 5 Step 4

---

### Task 0: 브랜치 준비

- [ ] **Step 1: 브랜치 만들기**

```bash
git switch -c feat/white-blue-categories
```

- [ ] **Step 2: 아직 커밋되지 않은 프로젝트 문서와 이번 설계·계획을 커밋**

`CLAUDE.md`, `.claude/rules/`, `docs/`, `mise.toml`이 아직 추적되지 않는다. 이후 태스크에서 이 파일들을 고치므로 먼저 원본을 커밋해 둔다.

```bash
git add CLAUDE.md .claude/rules docs mise.toml .gitignore
git commit -m "docs: 프로젝트 안내·기능 정의와 화면·분류 설계 문서 추가"
```

---

### Task 1: 저장소에 분류 추가·수정 넣기

**Files:**
- Modify: `apps/web/src/data/types.ts`
- Modify: `apps/web/src/data/localLedger.ts`
- Modify: `apps/web/src/data/queries.ts`
- Test: `apps/web/src/data/localLedger.test.ts`

**Interfaces:**
- Produces (`types.ts`):
  - `export interface NewCategoryInput { type: TransactionType; name: string; excludeFromTotal?: boolean }`
  - `export type CategoryPatch = Partial<Pick<Category, 'name' | 'hidden' | 'excludeFromTotal'>>`
- Produces (`localLedger.ts`, `createLocalLedger` 반환 객체):
  - `createCategory(input: NewCategoryInput): Promise<Category>`
  - `updateCategory(id: string, patch: CategoryPatch): Promise<Category>`
  - `export const CATEGORY_NAME_MAX = 20`
- Produces (`queries.ts`):
  - `useCreateCategory()`: `useMutation<Category, Error, NewCategoryInput>`
  - `useUpdateCategory()`: `useMutation<Category, Error, { id: string; patch: CategoryPatch }>`
  - 둘 다 성공하면 `ledgerKeys.all`을 무효화한다.

규칙(오류는 모두 `LedgerError`):

| 경우 | 동작 / 문구 |
|---|---|
| 이름 앞뒤 공백 | `trim()` 후 저장 |
| 빈 이름 | `분류 이름을 입력하세요.` |
| 21자 이상(`[...name].length`) | `분류 이름은 20자까지 쓸 수 있어요.` |
| 같은 유형에 같은 이름(보이는 분류) | `이미 있는 분류예요.` |
| 같은 유형에 같은 이름(숨긴 분류) | `숨긴 분류에 같은 이름이 있어요. 분류 관리에서 다시 보이게 하세요.` |
| 유형이 income/expense가 아님 | `수입인지 지출인지 고르세요.` |
| 없는 id로 수정 | `없는 분류입니다.` |
| 유형의 마지막 보이는 분류를 `hidden: true`로 | `보이는 분류가 하나는 있어야 해요.` |
| 수입 분류의 `excludeFromTotal` | 항상 `false`로 저장(요청이 true여도) |

같은 이름 판정은 자기 자신을 빼고, `trim()`한 이름을 `toLowerCase()`로 비교한다. 새 분류의 `id`는 `newId()`로 만들고, `sortOrder`는 같은 유형의 최댓값 + 1(없으면 0), `hidden`은 `false`로 정한다.

- [ ] **Step 1: 실패하는 테스트 쓰기** (`describe('createLocalLedger')` 안에 추가. 기존 `make()`, `lunch` 사용)

```ts
it('분류를 추가하면 같은 유형 맨 뒤에 붙고 기록에 쓸 수 있다', async () => {
  const ledger = make()
  const coffee = await ledger.createCategory({ type: 'expense', name: '  커피 ' })
  expect(coffee).toMatchObject({ id: 'id-1', type: 'expense', name: '커피', hidden: false, excludeFromTotal: false })
  const expenses = (await ledger.listCategories()).filter((c) => c.type === 'expense')
  expect(expenses.at(-1)?.id).toBe('id-1')
  expect(coffee.sortOrder).toBe(Math.max(...expenses.slice(0, -1).map((c) => c.sortOrder)) + 1)
  await expect(ledger.createTransaction({ ...lunch, categoryId: coffee.id })).resolves.toMatchObject({ categoryId: 'id-1' })
})

it('분류 이름이 비었거나 길거나 겹치면 만들지 않는다', async () => {
  const ledger = make()
  await expect(ledger.createCategory({ type: 'expense', name: '   ' })).rejects.toThrow('분류 이름을 입력하세요')
  await expect(ledger.createCategory({ type: 'expense', name: '가'.repeat(21) })).rejects.toThrow('20자')
  await expect(ledger.createCategory({ type: 'expense', name: ' 외식 ' })).rejects.toThrow('이미 있는 분류')
  // 다른 유형에는 같은 이름을 쓸 수 있다 (기본 '기타'가 양쪽에 있음)
  await expect(ledger.createCategory({ type: 'income', name: '외식' })).resolves.toMatchObject({ type: 'income' })
  await expect(ledger.createCategory({ type: 'expense', name: '가'.repeat(20) })).resolves.toBeTruthy()
})

it('숨긴 분류와 이름이 겹치면 다시 보이게 하라고 알려 준다', async () => {
  const ledger = make()
  await ledger.updateCategory('expense-10', { hidden: true }) // 교육
  await expect(ledger.createCategory({ type: 'expense', name: '교육' })).rejects.toThrow('숨긴 분류에 같은 이름')
})

it('수입 분류는 지출 합계 제외를 켤 수 없다', async () => {
  const ledger = make()
  const bonus = await ledger.createCategory({ type: 'income', name: '상여', excludeFromTotal: true })
  expect(bonus.excludeFromTotal).toBe(false)
  expect((await ledger.updateCategory(bonus.id, { excludeFromTotal: true })).excludeFromTotal).toBe(false)
})

it('분류 이름을 바꾸거나 숨겨도 그 분류의 내역은 그대로 남는다', async () => {
  const ledger = make()
  await ledger.createTransaction(lunch) // expense-2 외식
  const renamed = await ledger.updateCategory('expense-2', { name: '외식·배달' })
  expect(renamed.name).toBe('외식·배달')
  await ledger.updateCategory('expense-2', { hidden: true })
  expect(await ledger.listTransactions('2026-11')).toHaveLength(1)
  expect((await ledger.listCategories()).find((c) => c.id === 'expense-2')).toMatchObject({ name: '외식·배달', hidden: true })
  // 자기 이름 그대로 저장하는 건 중복이 아니다
  await expect(ledger.updateCategory('expense-2', { name: '외식·배달' })).resolves.toBeTruthy()
  await expect(ledger.updateCategory('expense-1', { name: '외식·배달' })).rejects.toThrow('숨긴 분류에 같은 이름')
})

it('지출 합계 제외를 켜고 끌 수 있다', async () => {
  const ledger = make()
  expect((await ledger.updateCategory('expense-1', { excludeFromTotal: true })).excludeFromTotal).toBe(true)
  expect((await ledger.updateCategory('expense-1', { excludeFromTotal: false })).excludeFromTotal).toBe(false)
})

it('유형마다 보이는 분류를 하나는 남긴다', async () => {
  const ledger = make()
  await ledger.updateCategory('income-1', { hidden: true })
  await ledger.updateCategory('income-2', { hidden: true })
  await ledger.updateCategory('income-3', { hidden: true })
  await expect(ledger.updateCategory('income-4', { hidden: true })).rejects.toThrow('보이는 분류가 하나는')
  await expect(ledger.updateCategory('income-1', { hidden: false })).resolves.toMatchObject({ hidden: false })
  await expect(ledger.updateCategory('income-4', { hidden: true })).resolves.toMatchObject({ hidden: true })
})

it('없는 분류는 고칠 수 없다', async () => {
  await expect(make().updateCategory('nope', { name: '새 이름' })).rejects.toThrow('없는 분류')
})
```

- [ ] **Step 2: 테스트가 실패하는지 확인**

Run: `pnpm --filter web exec vitest run src/data/localLedger.test.ts`
Expected: FAIL, `ledger.createCategory is not a function`

- [ ] **Step 3: `types.ts`에 `NewCategoryInput`·`CategoryPatch`, `localLedger.ts`에 `createCategory`·`updateCategory`·`CATEGORY_NAME_MAX` 구현**

이름 검증은 `validateCategoryName(state, type, name, selfId?)` 같은 내부 함수 하나로 두 메서드가 같이 쓴다. 쓰기는 기존 거래 메서드처럼 `load()` → 바꾸기 → `save()` 순서다.

- [ ] **Step 4: 테스트 통과 확인**

Run: `pnpm --filter web exec vitest run src/data/localLedger.test.ts`
Expected: PASS (기존 테스트 포함 전부)

- [ ] **Step 5: `queries.ts`에 `useCreateCategory`·`useUpdateCategory` 추가 후 타입 검사**

Run: `pnpm build`
Expected: 오류 없이 빌드 완료

- [ ] **Step 6: 커밋**

```bash
git add apps/web/src/data
git commit -m "feat: 분류 추가·수정 저장소 함수와 쿼리 훅 추가"
```

---

### Task 2: 흰 바탕·짙은 파랑·프리텐다드, 다크 모드 제거

**Files:**
- Modify: `apps/web/package.json` (pnpm으로)
- Modify: `apps/web/src/main.tsx` (글꼴 import)
- Modify: `apps/web/src/styles.css`
- Modify: `apps/web/src/App.tsx` (기록 버튼 마크업)
- Modify: `apps/web/src/components/TransactionList.tsx` (빈 화면 문구)
- Modify: `apps/web/index.html`, `apps/web/vite.config.ts`
- Modify: `docs/features.md`, `.claude/rules/web.md`, `README.md`

**Interfaces:**
- Produces: CSS 토큰. 이후 태스크는 이 이름만 쓴다.

| 토큰 | 값 | 쓰임 |
|---|---|---|
| `--bg` | `#FFFFFF` | body, 시트, PC 본문 카드 |
| `--surface` | `#F1F5FE` | 월 합계 카드 면 |
| `--surface-rule` | `#DBE4FA` | 합계 카드 안 구분선 |
| `--field` | `#FFFFFF` | 입력칸 |
| `--ink` | `#191F28` | 본문, 지출 금액, 선택된 '지출' 토글 |
| `--ink-soft` | `#6B7684` | 보조 글자 |
| `--rule` | `#E5E8EB` | 구분선, 테두리 |
| `--rule-soft` | `#F2F4F6` | 호버 면, 세그먼트 바탕, 막대 트랙 |
| `--accent` | `#1D4ED8` | 채운 버튼, 선택 칩, 탭 밑줄, 링크, 포커스, 막대 |
| `--accent-soft` | `#F1F5FE` | 관리 화면의 펼친 행 바탕 |
| `--on-accent` | `#FFFFFF` | 파란 면 위 글자 |
| `--income` | `var(--accent)` | 수입 금액 글자 |
| `--danger` | `#D1242F` | 삭제, 마이너스, 오류·안내 |
| `--backdrop` | `rgb(25 31 40 / 0.45)` | 시트 뒤 |
| `--fab-shadow` | `0 8px 18px -8px rgb(29 78 216 / 0.55)` | `+ 기록` 버튼 |
| `--font-sans` | `'Pretendard Variable', Pretendard, -apple-system, BlinkMacSystemFont, system-ui, 'Apple SD Gothic Neo', 'Malgun Gothic', sans-serif` | 전체 |

- [ ] **Step 1: 글꼴 패키지 바꾸기**

```bash
pnpm --filter web add pretendard@1.3.9
pnpm --filter web remove @fontsource/ibm-plex-sans-kr @fontsource-variable/hahmlet
```

`pretendard`에는 설치 스크립트가 없으므로 `allowBuilds`는 고치지 않는다. `main.tsx`의 글꼴 import 4줄은 `import 'pretendard/dist/web/variable/pretendardvariable-dynamic-subset.css'` 한 줄로 바꾼다.

- [ ] **Step 2: `styles.css` 바꾸기**

- 맨 위 설명 주석을 새 방향으로 고친다(흰 바탕, 포인트는 짙은 파랑 하나, 빨강은 삭제·마이너스·오류에만).
- `:root`를 위 토큰 표로 바꾸고 `@media (prefers-color-scheme: dark)` 블록을 지운다. 옛 토큰(`--paper`, `--page`, `--seal`, `--seal-text`, `--bar`, `--track`, `--seal-shadow`, `--font-serif`)을 쓰던 곳을 새 토큰으로 옮긴다.
- `--font-serif`를 쓰던 `.month-title`, `.sheet-head h2`, 1200px의 `.panel-title`은 `--font-sans`, `font-weight: 700`, `letter-spacing: -0.02em`으로 바꾼다.
- `.summary`는 테두리 없이 `background: var(--surface)`로 하고, `.sum-row` 구분선은 `--surface-rule`로 바꾼다. `.sum-total`의 `4px double` 선은 없앤다.
- `.day-head`의 아래 선은 `1px solid var(--ink)`로 바꾼다.
- `.panel-switch`는 밑줄 탭으로 바꾼다. 바탕 없이 아래에 `1px solid var(--rule)`, 버튼은 `--ink-soft`다. `[aria-pressed='true']`는 `color: var(--accent)`, `font-weight: 600`, `box-shadow: inset 0 -2px 0 var(--accent)`로 한다.
- 선택 칩(`.chip input:checked + span`)과 '수입' 토글은 `--accent` 면 + `--on-accent` 글자, '지출' 토글은 `--ink` 면이다. `.primary-button`은 `--accent` 면이다.
- `.seal` 규칙을 지우고 `.record-button`을 새로 만든다. 고정 위치는 기존 `.seal`과 같다(오른쪽 아래, safe-area 반영). `display: inline-flex; gap: 6px; height: 52px; padding: 0 22px; border-radius: 26px; background: var(--accent); color: var(--on-accent); font-size: 16px; font-weight: 600; box-shadow: var(--fab-shadow)`. 회전과 안쪽 고리(`::before`)는 없다. 누르면 `scale(0.96)`, PC(900px 이상)에서는 `height: 56px; right: 44px; bottom: 40px`다. `prefers-reduced-motion`에서는 transition을 끈다.

- [ ] **Step 3: 마크업과 문구**

- `App.tsx`: `className="seal"` 버튼을 `className="record-button"`으로 바꾸고 내용은 `<span aria-hidden="true">+</span>기록`이다. `aria-label="새 내역 기록"`은 그대로 둔다.
- `TransactionList.tsx` 빈 화면 문구: `오른쪽 아래 <strong>+ 기록</strong> 버튼을 눌러 첫 내역을 적어 보세요.`

- [ ] **Step 4: PWA·HTML 색**

- `index.html`: `theme-color` 메타 두 줄을 `<meta name="theme-color" content="#FFFFFF" />` 한 줄로 바꾼다.
- `vite.config.ts`: `PAPER` 상수를 `BACKGROUND = '#FFFFFF'`로 바꾸고 주석은 "src/styles.css의 --bg와 맞춘다"로 고친다. `workbox.runtimeCaching`에 글꼴 규칙을 추가한다. `urlPattern: ({ request }) => request.destination === 'font'`, `handler: 'CacheFirst'`, `options: { cacheName: 'fonts', expiration: { maxEntries: 150 } }`이다. 미리 받는 목록(precache)에는 글꼴을 넣지 않는다.

- [ ] **Step 5: 다크 모드 범위 문서 고치기**

- `docs/features.md`: 2.10의 `| P1 | 다크 모드 ★ | |` 줄과 4장 1단계의 ", 다크 모드"를 지운다. 3장 표에 `| 다크 모드 | 흰 바탕 한 가지로 결정 |` 줄을 넣는다.
- `.claude/rules/web.md`: 첫 항목에서 "라이트·다크 모드를 모두 확인한다."를 지운다.
- `README.md`: "모바일 우선 화면, PC에서는 사이드바 레이아웃, 다크 모드(시스템 설정을 따름)"를 "모바일 우선 화면, PC에서는 사이드바 레이아웃"으로 바꾼다.

- [ ] **Step 6: 확인**

Run: `pnpm test && pnpm lint && pnpm build`
Expected: 모두 통과. `grep -rn "prefers-color-scheme\|--seal\|--paper\|font-serif\|hahmlet\|ibm-plex" apps/web/src apps/web/index.html apps/web/vite.config.ts` 결과가 없다.

`agent-browser`로 `pnpm dev`를 390×844와 1440×900에서 열어 다음을 확인한다.
- 바탕이 흰색이다.
- 합계 카드가 옅은 파랑 면이고, 수입 금액이 파랑이다.
- 선택된 탭에 파란 밑줄이 있다.
- 오른쪽 아래에 파란 `+ 기록` 버튼이 있고, 제목이 고딕이다.
- 기록 시트에서 선택한 칩과 저장 버튼이 파랑이다.
- `agent-browser`에서 다크 색상 설정을 켜도 화면이 그대로 희다.

- [ ] **Step 7: 커밋**

```bash
git add apps/web pnpm-lock.yaml docs/features.md .claude/rules/web.md README.md
git commit -m "feat: 흰 바탕·파란 포인트와 프리텐다드로 화면 바꾸고 다크 모드 제거"
```

---

### Task 3: 앱 아이콘·파비콘 다시 그리기

**Files:**
- Modify: `apps/web/public/favicon.svg`
- Create: `apps/web/icons/icon.svg` (모서리 없이 꽉 찬 원본), `apps/web/icons/icon-maskable.svg`
- Modify: `apps/web/public/apple-touch-icon.png`, `pwa-192.png`, `pwa-512.png`, `pwa-maskable-512.png`

장부 줄 3개는 그대로 두고 빨간 도장을 `+`가 들어간 파란 원으로 바꾼다. `favicon.svg`는 다음과 같다.

```svg
<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64">
  <rect width="64" height="64" rx="14" fill="#FFFFFF"/>
  <rect x="0.5" y="0.5" width="63" height="63" rx="13.5" fill="none" stroke="#E5E8EB"/>
  <path d="M12 19h40M12 29h40M12 39h20" stroke="#191F28" stroke-width="3" stroke-linecap="round"/>
  <circle cx="44" cy="44" r="13" fill="#1D4ED8"/>
  <path d="M44 38.5v11M38.5 44h11" stroke="#FFFFFF" stroke-width="3" stroke-linecap="round"/>
</svg>
```

`icons/icon.svg`는 위에서 두 `rect`를 `<rect width="64" height="64" fill="#FFFFFF"/>` 하나로 바꾼 것이다(iOS가 모서리를 직접 깎음). `icons/icon-maskable.svg`는 `icon.svg`의 바탕 위 그림(path, circle, path)을 `<g transform="translate(6.4 6.4) scale(0.8)">`로 감싸 안전 영역 안에 넣은 것이다.

- [ ] **Step 1: SVG 3개 쓰기**

- [ ] **Step 2: PNG 만들기** (macOS `sips`)

```bash
cd apps/web
sips -s format png -z 180 180 icons/icon.svg --out public/apple-touch-icon.png
sips -s format png -z 192 192 public/favicon.svg --out public/pwa-192.png
sips -s format png -z 512 512 public/favicon.svg --out public/pwa-512.png
sips -s format png -z 512 512 icons/icon-maskable.svg --out public/pwa-maskable-512.png
```

- [ ] **Step 3: 확인**

Run: `sips -g pixelWidth -g pixelHeight apps/web/public/*.png`
Expected: 180/192/512/512. 네 PNG를 이미지로 열어 흰 바탕, 먹색 줄 3개, `+`가 든 파란 원이 보이는지, 빨강이 남지 않았는지 확인한다.

- [ ] **Step 4: 커밋**

```bash
git add apps/web/public apps/web/icons
git commit -m "feat: 앱 아이콘과 파비콘을 흰 바탕·파랑으로 다시 그리기"
```

---

### Task 4: 기록 화면에서 분류 바로 추가

**Files:**
- Modify: `apps/web/src/components/EntrySheet.tsx`
- Modify: `apps/web/src/styles.css`

**Interfaces:**
- Consumes: `useCreateCategory()`, `CATEGORY_NAME_MAX` (Task 1)
- Produces: CSS 클래스 `.chip-add`, `.category-add`, `.category-add-hint`. Task 5의 입력 줄도 같은 모양을 쓴다.

동작:
- 분류 칩(`fieldset.chips`) 맨 끝에 `<button type="button" className="chip-add">+ 새 분류</button>`를 둔다. 테두리는 `1px dashed var(--accent)`, 글자는 `--accent`, 크기는 칩과 같다.
- 누르면 칩 줄 아래에 `.category-add` 줄이 열리고 입력칸에 포커스가 간다. 입력칸은 `maxLength={CATEGORY_NAME_MAX}`, `placeholder="예: 커피"`, `enterKeyHint="done"`, `aria-label="새 분류 이름"`이다. 옆에 `<button type="button">추가</button>`가 있다. 아래에 `.category-add-hint`로 `지출 분류로 추가돼요` / `수입 분류로 추가돼요`를 지금 유형에 맞게 보여 준다. 다시 누르면 줄이 닫힌다.
- 입력칸 `onKeyDown`에서 Enter는 `preventDefault()` 후 추가한다. 바깥 폼은 제출되지 않는다. Escape는 `preventDefault()`와 `stopPropagation()` 후 줄만 닫는다. 시트(dialog)는 닫히지 않는다.
- 추가는 `createCategory.mutate({ type, name })`로 한다. 성공하면 `setCategoryId(created.id)`, 이름을 비우고 줄을 닫는다. 실패하면 오류 문구를 기존 `.form-error`(`setError`)로 보여 주고 줄은 열어 둔다.
- 금액·날짜·결제수단·메모 상태는 건드리지 않는다.

- [ ] **Step 1: 구현**

- [ ] **Step 2: 타입·린트**

Run: `pnpm lint && pnpm build`
Expected: 통과

- [ ] **Step 3: 커밋 전 화면 확인 준비** — `pnpm dev`를 켜고 `agent-browser`로 390×844에서 연다.

- [ ] **Step 4: 화면 확인** (Review Focus 1, 5)

1. `+ 기록` → 금액 `4500` → 메모 `라떼` → `+ 새 분류` → `커피` 입력 → **Enter**.
   기대: 시트가 열린 채 `커피` 칩이 선택되고, 금액 `4,500`과 메모 `라떼`가 남아 있다. 오류 문구는 없다.
2. `저장` → 목록 맨 위에 `커피 / 라떼 / 4,500원`이 보인다. '분류별 지출' 탭에 `커피`가 있다.
3. 다시 열어 `+ 새 분류` → `외식` → `추가`. 기대: `이미 있는 분류예요.`
4. `+ 새 분류` 입력칸에서 Escape. 기대: 입력 줄만 닫히고 시트는 열려 있다.
5. `수입`으로 바꾸고 `+ 새 분류`. 기대: 안내가 `수입 분류로 추가돼요`이다.
6. 20자 이름(`가나다라마바사아자차카타파하가나다라마바`)을 추가하고 폭 320에서 칩 줄이 가로로 넘치지 않는지 본다.

- [ ] **Step 5: 커밋**

```bash
git add apps/web/src/components/EntrySheet.tsx apps/web/src/styles.css
git commit -m "feat: 기록 화면에서 새 분류를 바로 추가"
```

---

### Task 5: 분류 관리 화면

**Files:**
- Create: `apps/web/src/components/CategoryManager.tsx`
- Modify: `apps/web/src/App.tsx`
- Modify: `apps/web/src/styles.css`

**Interfaces:**
- Consumes: `useCreateCategory()`, `useUpdateCategory()`, `CATEGORY_NAME_MAX` (Task 1). `.category-add` 모양 (Task 4). `.sheet`, `.sheet-body`, `.sheet-head`, `.type-toggle`, `.form-error` (기존).
- Produces: `export function CategoryManager(props: { categories: readonly Category[]; onClose: () => void }): JSX.Element`

동작:
- `App.tsx`: `const [managing, setManaging] = useState(false)`를 둔다. `.sidebar-foot` 맨 앞, CSV 버튼 위에 `<button type="button" className="text-button">분류 관리</button>`를 두고, `managing`이면 `<CategoryManager categories={categories.data ?? []} onClose={() => setManaging(false)} />`를 그린다.
- 시트는 `EntrySheet`처럼 마운트되면 `showModal()`, 배경을 누르면 닫힌다. 제목은 `분류 관리`, 오른쪽에 `닫기`가 있다. 그 아래 `.type-toggle`로 `지출 | 수입`을 전환하고, 기본은 지출이다. 유형을 바꾸면 펼친 행과 추가 줄이 닫힌다.
- 목록은 고른 유형의 분류를 `sortOrder` 순서로 보여 준다(숨긴 것 포함). 행에는 이름, `excludeFromTotal`이면 `합계 제외` 태그(기존 `.tag`)가 있다.
  - 보이는 분류: 오른쪽 `고치기` 버튼
  - 숨긴 분류: 이름을 흐리게(`--ink-soft` + 취소선), 오른쪽 `다시 보이기` 버튼. 누르면 즉시 `{ hidden: false }`
- `고치기`를 누르면 그 행만 펼친다. 다른 행을 펼치면 앞의 행은 저장하지 않고 닫는다. 펼친 행 바탕은 `--accent-soft`이고, 다음이 들어간다.
  - `<form>`: 이름 입력(현재 이름으로 채움, `maxLength={CATEGORY_NAME_MAX}`) + `저장`. 제출하면 `{ name }`을 저장하고 행을 닫는다.
  - 지출 분류만: `role="switch"` 버튼 `지출 합계에서 빼기`(`aria-checked`). 누르면 즉시 `{ excludeFromTotal: !current }`를 저장한다. 아래에 작게 `지난 달 합계에도 바로 반영돼요.`를 둔다.
  - `숨기기` 버튼. 누르면 즉시 `{ hidden: true }`를 저장하고 행을 닫는다.
- 목록 아래 `+ 분류 추가` 글자 버튼을 누르면 `.category-add` 모양의 `<form>`(입력 + `추가`)이 열린다. 제출하면 `createCategory({ type, name })`, 성공하면 줄을 닫는다.
- 모든 실패 문구는 시트 아래쪽 `.form-error`(role="alert")에 보여 준다. 다음 동작이 성공하면 지운다.

- [ ] **Step 1: 구현**

- [ ] **Step 2: 타입·린트**

Run: `pnpm lint && pnpm build`
Expected: 통과

- [ ] **Step 3: 화면 확인 준비** — 먼저 '외식' 지출 1건과 '용돈' 수입 1건을 기록해 둔다.

- [ ] **Step 4: 화면 확인** (390×844과 1440×900 둘 다. Review Focus 3, 4, 5)

1. `분류 관리` → `외식` `고치기` → 이름 `외식·배달` → `저장`. 기대: 닫으면 내역 목록과 '분류별 지출'에 `외식·배달`이 보인다.
2. `외식·배달` `고치기` → `지출 합계에서 빼기` 켜기. 기대: 행에 `합계 제외`가 붙고, 월 합계의 지출이 그만큼 줄고 "지출 합계에서 뺀 기록" 문구가 생긴다. 다시 끄면 원래대로 돌아온다.
3. `교육` `고치기` → `숨기기`. 기대: 행이 흐려지고 `다시 보이기`가 나온다. 기록 화면 칩에서 `교육`이 사라진다. `다시 보이기`를 누르면 돌아온다.
4. `수입`으로 전환 → `용돈`을 뺀 나머지를 모두 숨기고 `용돈` `숨기기`. 기대: `보이는 분류가 하나는 있어야 해요.` 오류가 보이고, `용돈`의 내역은 그대로다.
5. `+ 분류 추가` → `상여` → Enter. 기대: 수입 목록 맨 끝에 `상여`가 생긴다. 지출 쪽에서 `+ 분류 추가` → `교육`을 넣으면 숨긴 분류가 아니므로 `이미 있는 분류예요.`가 뜬다.
6. 폭 320에서 20자 이름 행과 펼친 행이 가로로 넘치지 않는다.

- [ ] **Step 5: 커밋**

```bash
git add apps/web/src/components/CategoryManager.tsx apps/web/src/App.tsx apps/web/src/styles.css
git commit -m "feat: 분류 관리 화면 추가 (추가·이름 변경·숨기기·합계 제외)"
```

---

### Task 6: 문서와 스크린샷 마무리

**Files:**
- Modify: `docs/features.md`, `README.md`
- Modify: `screenshots/desktop.png`, `screenshots/mobile.png`, `screenshots/mobile-entry.png`
- Delete: `screenshots/desktop-dark.png`, `screenshots/mobile-dark.png`

- [ ] **Step 1: 범위 문서 반영**

- `docs/features.md` 2.5 `추가, 이름 변경, 순서 변경, 숨기기 ★` 줄의 비고를 `분류는 1단계(대분류만). 첫 화면 버전: 추가(기록 화면에서 바로 추가 포함)·이름 변경·숨기기 완료, 순서 변경은 아직`으로 바꾼다.
- `README.md` '지금 되는 것'에 두 줄을 넣는다.
  - `분류 추가: 기록 화면의 '+ 새 분류'에서 바로 만들거나, '분류 관리'에서 추가`
  - `분류 관리: 이름 바꾸기, 숨기기·다시 보이기, '지출 합계에서 빼기' 켜고 끄기 (분류는 지우지 않고 숨김)`

- [ ] **Step 2: 스크린샷 다시 찍기**

예시 내역(급여, 외식, 생활, 쇼핑, 저축 등 이번 달 여러 건)이 있는 상태에서 찍는다.
- `mobile.png`·`mobile-entry.png`: 1170×2532. `agent-browser set device "iPhone 14"`처럼 390×844 @3x로 찍는다.
- `desktop.png`: 1440×900

다크 스크린샷 2장은 `git rm`으로 지운다.

- [ ] **Step 3: 최종 확인**

Run: `pnpm test && pnpm lint && pnpm build && sips -g pixelWidth -g pixelHeight screenshots/*.png`
Expected: 모두 통과. 스크린샷은 3장이고 크기는 위와 같다.

- [ ] **Step 4: 커밋**

```bash
git add docs/features.md README.md screenshots
git commit -m "docs: 분류 관리 범위와 새 화면 스크린샷 반영"
```
