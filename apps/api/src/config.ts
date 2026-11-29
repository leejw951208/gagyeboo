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
