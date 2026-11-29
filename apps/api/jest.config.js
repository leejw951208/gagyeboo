// e2e 테스트는 gagyeboo_test DB에 붙는다. 공통 패키지는 빌드 없이 src를 바로 읽는다
/** @type {import('jest').Config} */
module.exports = {
  rootDir: '.',
  testEnvironment: 'node',
  testRegex: '.*\\.(spec|e2e-spec)\\.ts$',
  transform: { '^.+\\.ts$': '@swc/jest' },
  moduleNameMapper: {
    '^@gagyeboo/shared$': '<rootDir>/../../packages/shared/src/index.ts',
    '^@gagyeboo/shared/schema$': '<rootDir>/../../packages/shared/src/db/schema/index.ts',
    '^(\\.{1,2}/.*)\\.js$': '$1',
  },
  globalSetup: '<rootDir>/test/global-setup.ts',
  setupFiles: ['<rootDir>/test/env.ts'],
}
