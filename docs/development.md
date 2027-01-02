# 개발 문서

설치와 사용 방법은 [README](../README.md)에 있습니다.

장부는 이 맥에서 도는 API 서버(`apps/api`)와 PostgreSQL에 있고, 집 와이파이 안의 기기가 화면으로 함께 씁니다(로그인 없음).
한 기기에서 적으면 서버의 변경 알림(SSE)으로 다른 기기 화면도 바로 바뀝니다.

## 실사용

소스에서 직접 빌드해 DB·서버·화면을 한 번에 올립니다. 미리 만든 이미지로 쓰는 방법은 README에 있습니다. 화면은 서버(8080)가 함께 내 줍니다.

```sh
git clone https://github.com/leejw951208/gagyeboo.git && cd gagyeboo   # 처음 한 번
colima start                     # Docker 엔진(로그인 때 자동으로 켜 두려면 brew services start colima)
docker compose up -d --build     # DB + 서버 + 화면
```

- 같은 와이파이의 PC·휴대폰에서 `http://<이 맥의 내부 주소>:8080`으로 접속합니다(예: http://192.168.0.5:8080). 휴대폰은 홈 화면에 추가하면 앱처럼 쓸 수 있습니다.
- 기록은 `db-data` Docker 볼륨의 `gagyeboo` DB에 있습니다. 컨테이너를 내렸다 올려도 남습니다(`docker compose down -v`는 볼륨까지 지우니 쓰지 않습니다).
- 서버는 켜질 때 마이그레이션을 적용하고(`RUN_MIGRATIONS=true`), `restart: unless-stopped`라 맥을 다시 켜도 Colima가 켜져 있으면 함께 올라옵니다.
- 끄기: `docker compose stop`, 다시 켜기: `docker compose start`
- 새 버전으로 올리기: `git pull && docker compose up -d --build`
- 설치용 구성(`install/docker-compose.yml`)과 프로젝트 이름(`gagyeboo`)·볼륨이 같습니다. 한 컴퓨터에서 둘을 함께 띄우지 않습니다.

### 옛 기록 옮기기

서버에 붙기 전에 브라우저에 적어 둔 기록(`localStorage`의 `gagyeboo:v1`)은 **그때 쓰던 주소에만** 있습니다. 브라우저 저장소는 주소(호스트+포트)마다 따로라서 실사용 주소(`:8080`)에서는 보이지 않고, 옮길지 묻는 안내도 뜨지 않습니다. 그래서 한 번만 예전 주소로 화면을 띄워 그 자리에서 실사용 서버로 옮깁니다.

1. 실사용 구성을 올립니다: `docker compose up -d --build`
2. 예전 주소의 화면을 실사용 서버에 붙여 띄웁니다. `API_TARGET`을 주지 않으면 `/api`가 개발 API(3000, 개발 DB `gagyeboo_dev`)로 가니 꼭 붙입니다.
   ```sh
   API_TARGET=http://localhost:8080 pnpm --filter web dev --host
   ```
   예전에 `pnpm preview`(4173)로 쓰던 기기가 있으면 `pnpm --filter web build && API_TARGET=http://localhost:8080 pnpm --filter web preview --host`로 띄웁니다(옛 화면이 그대로 보이면 한 번 닫았다 다시 엽니다).
3. 기기마다 **예전에 쓰던 바로 그 주소**로 엽니다. 휴대폰은 `http://<이 맥의 내부 주소>:5173`(예: http://192.168.0.5:5173), 이 맥은 `http://localhost:5173`입니다. 아이폰에서 그 주소로 홈 화면에 추가한 아이콘으로 썼다면 Safari가 아니라 그 아이콘으로 엽니다(둘은 저장 공간이 따로입니다).
4. 화면 위 안내에서 `옮기기`를 누릅니다. **누구든 8080에서 기록하기 전에** 합니다. 서버는 장부가 비어 있을 때만 받으므로 처음 옮긴 기기 하나만 들어갑니다. 가장 기록이 많은 기기로 먼저 옮기세요. 두 번째 기기는 `서버에 이미 기록이 있어 이 기기의 기록은 옮기지 않았어요.`가 뜨고, 그 기록은 그 브라우저에 그대로 남습니다.
5. 다 옮겼으면 개발 서버를 끕니다(Ctrl+C). 이후로는 `http://<이 맥의 내부 주소>:8080`으로만 씁니다.

- 옮긴 뒤에도 브라우저의 원본은 지우지 않고 `gagyeboo:v1:moved:<시각>` 키로 보관합니다.
- 서버가 옮길 수 없는 기록이라고 하면 그 이유와 `닫기`가 나옵니다. 닫으면 다시 묻지 않고, 기록은 브라우저에 그대로 둡니다.
- 안내를 다시 보려면(서버 장부를 비우고 다시 옮기는 등) 그 주소에서 브라우저 개발자 도구의 Local Storage를 열어 `gagyeboo:v1:moved:<시각>` 값을 `gagyeboo:v1` 키로 복사하고, `gagyeboo:v1:move-declined` 키를 지운 뒤 새로 고칩니다.

## 배포

다른 사람이 받는 설치용 ZIP과 도커 이미지는 `v`로 시작하는 태그를 올리면 GitHub Actions(`.github/workflows/release.yml`)가 만듭니다.

```sh
git checkout main && git pull
git tag -a v1.1.0 -m "바뀐 내용을 쓰는 사람 눈높이로 몇 줄 적는다"
git push origin v1.1.0
```

- 태그에 적은 설명(`-m`)이 배포 페이지에 그대로 나옵니다. 여러 줄이면 `-m` 대신 `-F <파일>`을 씁니다. `#`으로 시작하는 줄은 git이 지우니 제목은 굵은 글씨로 적습니다.
- 이미지: `ghcr.io/leejw951208/gagyeboo`의 `latest`와 버전 태그(amd64·arm64). 설치용 구성은 `latest`를 받습니다.
- ZIP: `gagyeboo-mac.zip`, `gagyeboo-windows.zip`을 GitHub 릴리스에 올립니다. 로컬에서 만들어 보려면 `python3 install/pack.py <출력 폴더>`를 실행합니다.
- 첫 배포 뒤 GitHub 패키지 설정에서 이미지가 공개(Public)인지 확인합니다. 비공개면 다른 사람이 받을 수 없습니다.
- 메뉴의 '새 버전으로 바꾸기'는 이미지만 새로 받습니다. `install/`의 파일이 바뀌면 사용자가 ZIP을 다시 받아야 합니다.
- 실행 도구는 Mac(`install/mac/가계부.command`)과 Windows(`install/windows/gagyeboo.ps1`)가 같은 동작을 하도록 함께 고칩니다.

## 개발

필요한 것: [mise](https://mise.jdx.dev) (Node·pnpm 버전을 `mise.toml`에 맞춰 줍니다)

```sh
mise install     # Node 24, pnpm 12 설치 (처음 한 번)
pnpm install     # 의존성 설치 (처음 한 번)
pnpm dev         # 화면 개발 서버 → http://localhost:5173 (API 서버는 켜지 않습니다. `pnpm dev:api`로 따로 켭니다)
```

`pnpm dev`는 화면만 띄우고 `/api`를 API 서버로 넘기기만 하므로, 개발 DB·서버는 아래 '서버 실행'(`docker compose up -d db`, `pnpm --filter api db:migrate`, `pnpm dev:api`)으로 먼저 켭니다. 같은 와이파이의 휴대폰에서 보려면 `pnpm --filter web dev --host`로 띄우고(`/api`는 개발 서버가 3000으로 넘김), 터미널에 나오는 `Network:` 주소로 접속합니다. `/api`를 넘길 곳은 환경변수 `API_TARGET`으로 바꿀 수 있습니다(기본 `http://localhost:3000`, 위 '옛 기록 옮기기').

| 명령 | 하는 일 |
|---|---|
| `pnpm dev` | 화면 개발 서버(API는 켜지 않음). `/api`는 `API_TARGET`(기본 `pnpm dev:api`의 3000)으로 넘김 |
| `pnpm dev:api` | API 서버 → http://localhost:3000/api (아래 '서버 실행') |
| `pnpm test` | 테스트 (화면·공통 패키지 Vitest, API Jest) |
| `pnpm lint` | 린트 (oxlint) |
| `pnpm build` | 타입 검사 후 빌드 (`apps/web/dist`, `apps/api/dist`) |
| `pnpm preview` | 빌드 결과를 로컬에서 열기 (서비스 워커 포함, `/api`는 `pnpm dev`와 같이 넘김) |

## 서버 실행

DB는 Docker(Colima)로 띄웁니다. 컨테이너 하나에 DB가 세 개 있습니다.

| DB | 쓰임 |
|---|---|
| `gagyeboo` | 실사용 |
| `gagyeboo_dev` | 개발(`pnpm dev:api` 기본값) |
| `gagyeboo_test` | 테스트(테스트마다 비움) |

```sh
colima start                       # Docker 엔진 (로그인 때 자동으로 켜 두려면 brew services start colima)
docker compose up -d db            # PostgreSQL 18 → 127.0.0.1:5432
pnpm --filter api db:migrate       # 개발 DB에 마이그레이션 적용
pnpm dev:api                       # API 서버 → http://localhost:3000/api/health
```

- 새 마이그레이션이 들어 있는 커밋을 받았으면 `pnpm --filter api db:migrate`를 다시 실행합니다.
- 서버는 켜질 때와 매일 0시(한국 시간)에 날짜가 된 자동 기록 회차를 채웁니다.
- 다른 DB를 쓰려면 `DATABASE_URL`을 넘깁니다(`.env.example` 참고).
- 표를 바꾸면 `packages/shared/src/db/schema`를 고친 뒤 `pnpm --filter api db:generate`로 마이그레이션을 만듭니다.
- `pnpm test`의 API 테스트는 `gagyeboo_test`에 붙으므로 DB 컨테이너가 켜져 있어야 합니다.

## API

모든 경로는 `/api` 아래에 있고 로그인은 없습니다. 오류는 `{ message }`로 돌아옵니다.

| 영역 | 경로 |
|---|---|
| 상태 | `GET /api/health` |
| 카테고리 | `GET·POST /api/categories`, `PATCH·DELETE /api/categories/:id`, `GET /api/categories/:id/references` |
| 사람 | `GET·POST /api/people`, `PATCH /api/people/:id`(`{ name?, hidden? }`. `hidden: true`는 목록에서 빼기, `false`는 다시 추가), `GET /api/people/:id/references`(그 사람 몫의 내역·휴지통 내역·자동 기록 수), `DELETE /api/people/:id?moveTo=`(완전히 지우기. 기록이 있으면 `shared`나 다른 사람 id로 옮긴 뒤 지우고, `moveTo`가 없으면 400) |
| 내역 조회 | `GET /api/entries?month=YYYY-MM`(그 달 내역과 예정 자동 기록 회차), `GET /api/category-usage`, `GET /api/payment-methods` |
| 거래 | `POST /api/transactions`(본문에 화면이 정한 `id`(uuid)를 넣을 수 있다. 그 id의 내역이 이미 있으면(휴지통 포함) 아무것도 바꾸지 않고 그 내역을 201로 준다. 모양이 틀리면 400), `PATCH·DELETE /api/transactions/:id`(고치기 본문에 `merchant`가 없으면 가맹점은 그대로, `null`이면 지움), `POST /api/transactions/:id/recurring`(일반 내역을 자동 기록으로, 본문은 자동 기록 만들기와 같음) |
| 검색 | `GET /api/transactions/search?q=검색어`(모든 달의 살아 있는 내역 중 가맹점·메모·카테고리·결제수단 이름에 검색어가 든 것, 숫자면 같은 금액도. `{ items, total }`로 거래일이 늦은 순서 최대 200건과 전체 건수. 검색어는 앞뒤 공백을 뺀 1~50자) |
| 휴지통 | `GET /api/transactions/trash`(지운 내역, 지운 시각이 늦은 순서), `POST /api/transactions/delete`(여러 건 지우기), `POST /api/transactions/restore`(되살리기). 두 POST의 본문은 `{ ids }`(1~500개, 없는 id가 하나라도 있으면 아무것도 바꾸지 않고 404), `DELETE /api/transactions/trash`(휴지통 비우기. 실제로 지워 되돌릴 수 없음) |
| 문자 붙여넣기 | `POST /api/transactions/lookup`(본문 `{ items }` 1~50건, 초안마다 해석 결과 `{ type, amount, date, merchant, cancel }`만 받는다. 읽기만 해서 200이고 변경 알림을 보내지 않는다. 초안 순서대로 `{ suggestedCategoryId, duplicates, original }`), `POST /api/transactions/apply`(본문 `{ create, trash, reduce }`로 새 내역 만들기·원래 내역 휴지통·금액 줄이기를 한 트랜잭션으로, 201로 만든 내역. 하나라도 틀리면 아무것도 바꾸지 않음) |
| 자동 기록 | `GET·POST /api/recurring-rules`, `PATCH·DELETE /api/recurring-rules/:id`, `POST /api/recurring-rules/:id/end` |
| 자동 기록 회차 | `PUT /api/recurring-rules/:id/occurrences/:date`('이 내역만'), `PUT /api/recurring-rules/:id/from/:date`('이후 모두'), `DELETE /api/recurring-rules/:id/occurrences/:date`(그 회차부터 끝냄), `POST /api/recurring-rules/:id/occurrences/:date/end`(그 회차까지 남기고 끝냄), `POST .../occurrences/:date/skip`(그 회차만 건너뜀: 휴지통으로 보내고 자동 기록은 이어 감, 200으로 건너뛴 내역), `GET .../occurrences/:date/delete-preview`(지우기 전 안내) |
| 예산 | `GET /api/allocations/:month`, `POST /api/allocations/start`, `PUT /api/allocations/:month` |
| 통계 | `GET /api/stats/months?end=YYYY-MM`(보는 달과 그 앞 5개월의 달별 `{ month, income, expense, excludedExpense }`, 오래된 달부터. 월 요약과 같은 규칙으로 예정·휴지통은 빼고 셈) |
| 옛 기록 가져오기 | `POST /api/import`(브라우저 저장소에 있던 장부 전체. 서버 장부에 내역·자동 기록·예산이 없을 때만 받고 아니면 409, 카테고리까지 통째로 바꾸며 모든 id를 새 uuid로 바꾼다) |
| 변경 알림 | `GET /api/events` (SSE) |

`GET /api/events`는 장부가 바뀔 때마다 요청을 보낸 기기를 포함해 연결된 모든 기기에 `{ "type": "changed" }`를 보냅니다. 서버가 날짜가 된 자동 기록 회차를 채웠을 때도 보냅니다. 연결은 30초마다 빈 주석으로 유지하며, 받으면 화면은 장부를 다시 불러옵니다.
`/api/health`와 `/api/events`를 뺀 장부 요청(카테고리·내역·자동 기록·예산, 서버의 자동 기록 회차 채우기 포함)은 DB 트랜잭션 하나 안에서 전역 잠금을 잡고 처리해, 두 기기가 동시에 써도 한 번에 하나씩 반영됩니다.

## 지금 되는 것

- 지출·수입 기록: 금액 → 카테고리 → 저장. 빠른 금액 버튼(+1천 / +5천 / +1만), 자주 쓴 카테고리가 앞에 옴
- 날짜(기본 오늘, 한국 시간), 결제수단 라벨(선택), 메모(선택)
- 내역 고치기, 삭제(휴지통 방식으로 `deletedAt`만 기록)
- 여러 건 지우기: 목록 보기의 '선택'으로 여러 건을 골라 한 번에 휴지통으로, 지운 뒤 6초 동안 '되돌리기'
- 휴지통: 메뉴(PC는 왼쪽, 휴대폰은 오른쪽 위 버튼)의 '휴지통'에서 지운 내역을 보고 줄마다 되살리거나 한 번에 비우기(실제 삭제)
- 월별 내역: 날짜·카테고리·적요·금액 칸이 있는 장부 한 표에 일별·월 합계 표시, 지난달·다음 달 이동
- 필터: 내역 위 '필터'로 보는 달의 내역을 유형·카테고리·결제수단·자동 기록만으로 거름(목록·달력 모두, 달을 바꿔도 유지, 앱을 다시 열면 풀림)
- 검색: 내역 위 돋보기로 모든 달의 가맹점·메모·카테고리·결제수단·금액을 찾아 달별로 보고, 누르면 바로 고치기
- 문자 붙여넣기: 새 기록 시트의 '문자 붙여넣기'에 카드·은행 문자를 여러 건 붙여넣으면 이 기기에서 해석해 문자마다 초안 카드를 만듦. 같은 가맹점의 지난 카테고리를 미리 고르고, 이미 있는 내역은 경고, 취소 문자는 원래 내역을 휴지통으로 보내거나 줄이자고 제안. 확인하고 'N건 저장'으로 한 번에 저장(가맹점은 내역 줄·검색·CSV에도 보임)
- 이번 달 합계: 수입 / 지출 / 남은 돈, 지난달 대비 지출 증감
- 통계 탭: 카테고리별 지출 비중, 최근 6개월 수입·지출 막대그래프와 6개월 평균 지출, 고정비·변동비('고정비로 세기'를 켠 공용 몫 자동 기록 지출과 그 밖, 예산의 고정비 줄과 같은 기준), 살림 습관(돈 안 쓴 날·하루 평균 지출·가장 많이 쓴 날·기록 횟수)
- `지출 합계에 넣지 않기` 카테고리(기본값: 저축)는 기록은 남기고 지출 합계에서 뺌
- 카테고리 찾기·추가: 기록 화면의 카테고리 칸에 글자를 넣으면 맞는 칩만 남고, 없는 이름은 저장할 때 새 카테고리로 만들어짐. '카테고리'에서도 추가
- 카테고리: 목록의 각 줄에서 바로 이름 바꾸기·'지출 합계에서 빼기' 켜고 끄기(연필), 삭제(휴지통, 내역은 다른 카테고리로 옮김)
- 카테고리 표시 글자·색: 카테고리 줄의 도장을 눌러 이름의 글자와 색을 고르면 바로 저장('기본 모양으로'로 되돌림). 내역 목록·달력·휴지통·자동 기록·카테고리별 지출에 도장으로 보이고, 색은 통계 막대에 씀
- 카테고리별 월 한도: 카테고리에서 지출 카테고리를 고칠 때(연필) 월 한도를 두면, 카테고리별 지출에 한도 대비 남은 금액이 보이고 80% 이상이면 주황, 넘으면 빨강
- 달력 보기: 내역 위 달력 버튼으로 전환, 일별 합계(줄인 금액), 날짜를 누르면 그날 내역과 바로 기록
- 사람: 메뉴의 '사람'에서 추가·이름 바꾸기·목록에서 빼기(지난 기록은 그대로 남음)·완전히 삭제(기록을 다른 몫으로 옮김)
- 예산: 수입을 공용·사람·고정비·저축·투자 줄로 나눠 예산을 정하고, 내역의 누구 몫으로 이번 달 예산 대비 실제를 봄('고정비로 세기'를 켠 공용 몫 자동 기록 지출은 고정비 줄로, 저축·투자 같은 합계에 안 넣는 카테고리는 누구 몫이든 저축·투자 줄로, 달마다 따로 저장)
- 하루에 써도 되는 금액: 예산 정하기에서 '하루 금액 보기'를 켠 줄(공용·사람, 시작할 때는 공용)에 이번 달 남은 돈 ÷ 오늘 포함 남은 날 수를 보여 줌(남은 예정 자동 기록 지출은 미리 뺌)
- 오프라인 입력: 서버(집 맥)에 닿지 못할 때 적은 새 내역(일반 지출·수입)은 이 기기에 두었다가('연결되면 보낼게요.') 연결되면 보냄. 그동안 그 날짜의 목록·달력에 '보내기 전'으로 보이고 합계에는 들어가지 않음. 내역 칸 위 '아직 보내지 않은 내역 N건 · 지금 보내기', 서버가 거절하면 그 문구와 함께 지우기·고쳐서 다시 보내기. 고치기·지우기·자동 기록 등록은 연결된 뒤에
- 앱 안 알림: 맨 위 종 버튼에 새 알림 수. 이번 달 자동 기록, 카테고리 한도·예산 80%·100% 도달을 시각이 늦은 순서로 보여 줌(읽음은 기기마다 따로)
- 자동 기록: 기록 화면에서 '자동 기록'을 켜 매월·매월 말일·매년으로 등록, 종료 년·월 선택. 서버가 날짜가 된 회차를 기록하고 앞으로의 회차는 '예정'으로 보여 줌(합계에는 넣지 않음)
- 자동 기록 내역 고치기: '이 내역만 저장' / '이후 내역도 모두 바꾸기', 삭제하면 그 회차부터 이후가 지워지고 자동 기록이 끝남, '자동 기록 끄기'는 그 내역까지 남기고 끝냄
- 자동 기록 회차 하나만 건너뛰기: 자동 기록 내역에서 '삭제'를 한 번 누르면 나오는 '이 회차만 건너뛰기'. 그 회차만 휴지통으로 가고 자동 기록은 이어지며, 6초 동안 '되돌리기'·휴지통에서 되살리기
- 이미 적은 내역을 '내역 고치기'에서 자동 기록을 켜 자동 기록으로 바꿈
- 자동 기록 화면: 목록, 이번 달 자동 기록 수입·지출, 설정 고치기, 자동 기록 끝내기
- 이 달 내역 CSV 내보내기 (UTF-8 BOM, 엑셀에서 한글이 깨지지 않음)
- 모바일 우선 화면, PC에서는 사이드바 레이아웃
- PWA 설치용 manifest·서비스 워커 (`pnpm build` 결과물에서 동작)

전체 기능 범위와 우선순위는 [`docs/features.md`](features.md)에 있습니다.

## 데이터

- 서버(이 맥)의 PostgreSQL에 저장합니다. 화면은 `/api`로 읽고 쓰며, 서버가 꺼져 있으면 연결 안내를 보여 줍니다(새 내역은 아래 보낼 줄에 둠).
- 서버에 닿지 못해 저장하지 못한 새 내역은 기기마다 브라우저 `localStorage`(`gagyeboo:outbox`)에 두었다가 연결되면 보냅니다. 화면이 정한 id로 보내 다시 보내도 서버에 하나만 생깁니다. 연결 없이도 기록 시트를 쓸 수 있게 마지막으로 받은 카테고리·결제수단·자주 쓴 카테고리를 `gagyeboo:offline-cache`에 둡니다(한 번도 연결된 적 없는 기기는 적을 수 없음). iOS 홈 화면 앱과 Safari는 따로 둡니다.
- 금액은 원 단위 정수, 날짜는 `YYYY-MM-DD`(한국 시간)로 다룹니다.
- 붙여넣은 금융 문자 원문은 서버로 보내거나 저장하지 않습니다. 브라우저에서 해석하고, 확인한 결과(유형·금액·날짜·가맹점 등)만 서버에 보냅니다. 원문은 붙여넣기 시트를 닫으면 사라집니다(브라우저 저장소에도 두지 않음).
- 앱 안 알림을 마지막으로 연 시각은 기기마다 브라우저 `localStorage`(`gagyeboo:alerts-seen`)에만 둡니다(iOS 홈 화면 앱과 Safari는 따로 셉니다).
- 서버에 붙기 전에 브라우저 `localStorage`(`gagyeboo:v1`)에 적어 둔 기록이 있으면, 화면 위에서 서버로 옮길지 묻습니다(서버 장부가 비어 있을 때만 옮김). 그 기록은 예전에 쓰던 주소에만 있으니 위 '옛 기록 옮기기' 순서대로 그 주소에서 옮깁니다. 옮긴 값은 지우지 않고 `gagyeboo:v1:moved:<시각>` 키로 보관합니다.

## 구조

```
apps/web                 React + Vite SPA, PWA(vite-plugin-pwa)
  src/lib                CSV 내보내기, 내역 필터·검색 결과 묶기, 금융 문자 해석(smsParse) 같은 화면 계산
  src/data               서버 API 클라이언트(apiLedger)·변경 알림(SSE)·옛 기록 옮기기·오프라인 입력(보낼 줄·기기에 둔 목록), TanStack Query 훅
  src/components         화면 조각
install                  설치용 파일: 도커 구성, Mac·Windows 실행 도구, ZIP 만들기(pack.py)
packages/shared
  src/ledger             장부 코어(@gagyeboo/shared/ledger): 규칙·데이터 모델, 날짜(한국 시간)·금액·월 집계
```

화면은 모든 데이터를 TanStack Query 훅(`src/data/queries.ts`)으로 서버 API에서 읽습니다.
`apiLedger.ts`는 장부 코어와 같은 함수 모양으로 API를 부르고, 변경 알림을 받으면 장부 쿼리를 모두 다시 불러옵니다.
