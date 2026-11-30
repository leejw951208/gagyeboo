// 테스트는 언제나 테스트 DB를 쓴다(개발·실사용 DB를 건드리지 않게)
export const TEST_DATABASE_URL = 'postgres://gagyeboo:gagyeboo@127.0.0.1:5432/gagyeboo_test'
process.env.DATABASE_URL = TEST_DATABASE_URL
