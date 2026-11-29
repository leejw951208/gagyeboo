---
paths:
  - "package.json"
  - "apps/*/package.json"
  - "packages/*/package.json"
  - "pnpm-lock.yaml"
  - "pnpm-workspace.yaml"
  - "mise.toml"
---
# 의존성

- 패키지 관리자는 pnpm만 쓴다. npm, yarn은 쓰지 않는다.
- `pnpm-lock.yaml`은 직접 편집하지 않는다. `pnpm install` / `pnpm add`로만 바꾼다.
- 특정 앱에만 필요한 의존성은 그 앱에 추가한다(`pnpm --filter <앱> add ...`). 루트에는 공통 개발 도구만 둔다.
- 앱끼리 코드를 공유할 때는 `packages/shared`에 두고 `workspace:*`로 참조한다. `apps/web`과 `apps/api`가 서로를 직접 import하지 않는다.
- Node·pnpm 버전은 `mise.toml`에서만 바꾼다. 루트 `package.json`의 `packageManager`도 같은 pnpm 버전으로 맞춘다.
- 설치 스크립트(preinstall/install/postinstall)가 있는 의존성을 추가하면 `pnpm-workspace.yaml`의 `allowBuilds`에 허용 여부와 이유를 주석으로 적는다.
