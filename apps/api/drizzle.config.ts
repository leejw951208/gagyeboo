import { defineConfig } from 'drizzle-kit'

// 표 정의는 공통 패키지에, 마이그레이션 SQL은 여기(apps/api)에 둔다(.claude/rules/migrations.md)
export default defineConfig({
  dialect: 'postgresql',
  schema: '../../packages/shared/src/db/schema/*.ts',
  out: './src/db/migrations',
  dbCredentials: {
    url: process.env.DATABASE_URL ?? 'postgres://gagyeboo:gagyeboo@127.0.0.1:5432/gagyeboo_dev',
  },
})
