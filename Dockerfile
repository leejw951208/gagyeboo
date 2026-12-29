# 실사용 이미지: API 서버가 화면(web 빌드)도 함께 내 준다.
# 1단계 build: 전체 의존성 설치 후 shared·api·web 빌드, 실행에 필요한 것만 /out에 모은다.
# 결과물에 CPU별 파일이 없어 빌드는 빌드하는 컴퓨터의 CPU로 한 번만 하고, amd64·arm64 이미지에 같이 쓴다.
FROM --platform=$BUILDPLATFORM node:24-slim AS build
ENV CI=true
RUN corepack enable && corepack prepare pnpm@12.9.1 --activate
WORKDIR /repo

# 캐시를 위해 매니페스트부터 복사해 의존성을 설치한다.
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
COPY apps/api/package.json apps/api/
COPY apps/web/package.json apps/web/
COPY packages/shared/package.json packages/shared/
RUN pnpm install --frozen-lockfile

COPY . .
RUN pnpm build

# api의 운영 의존성(워크스페이스 shared 포함)을 뽑아 낸다. api의 dist(마이그레이션 포함)도 함께 복사된다.
RUN pnpm --filter api deploy --prod /out \
 && cp -r apps/web/dist /out/web-dist

# 2단계 runtime: 실행에 필요한 것만 담는다.
FROM node:24-slim AS runtime
ENV NODE_ENV=production \
    PORT=3000 \
    WEB_DIST=/app/web-dist \
    RUN_MIGRATIONS=true \
    TZ=Asia/Seoul
WORKDIR /app
COPY --from=build --chown=node:node /out ./
USER node
EXPOSE 3000
CMD ["node", "dist/main.js"]
