import { fileURLToPath } from 'node:url'

// 설정은 환경 변수에서 읽고, 없으면 개발 기본값을 쓴다(.env 파일 없이도 바로 돈다)

const DEV_DATABASE_URL = 'postgres://gagyeboo:gagyeboo@127.0.0.1:5432/gagyeboo_dev'

/** DB 주소. 기본은 개발 DB(gagyeboo_dev). 실사용은 Docker 구성에서 넘긴다 */
export function databaseUrl(): string {
  return process.env.DATABASE_URL ?? DEV_DATABASE_URL
}

/** 서버 포트. 기본 3000 */
export function port(): number {
  const value = Number(process.env.PORT)
  return Number.isInteger(value) && value > 0 ? value : 3000
}

/** 켜질 때 마이그레이션을 적용할지. 실사용 컨테이너만 RUN_MIGRATIONS=true로 켠다(개발은 pnpm db:migrate) */
export function runMigrationsOnStart(): boolean {
  return process.env.RUN_MIGRATIONS === 'true'
}

/**
 * 마이그레이션 SQL 폴더. 기본은 이 파일 옆의 db/migrations다:
 * 개발·테스트(src)에서는 src/db/migrations, 빌드(dist)에서는 nest build가 복사해 둔 dist/db/migrations.
 * 다른 곳에 두면 MIGRATIONS_DIR로 알려 준다
 */
export function migrationsDir(): string {
  return process.env.MIGRATIONS_DIR || fileURLToPath(new URL('./db/migrations', import.meta.url))
}

/** 화면 빌드 폴더(apps/web/dist). 주면 서버가 화면도 `/`에서 낸다(실사용 컨테이너). 개발 때는 Vite가 낸다 */
export function webDist(): string | undefined {
  return process.env.WEB_DIST || undefined
}
