// e2e 테스트는 gagyeboo_test DB에 붙는다. 공통 패키지는 빌드 없이 src를 바로 읽는다.
// Nest 12와 이 앱은 ESM이라 Jest를 --experimental-vm-modules로 돌린다(package.json의 test)
/** @type {import('jest').Config} */
export default {
  rootDir: '.',
  testEnvironment: 'node',
  testRegex: '.*\\.(spec|e2e-spec)\\.ts$',
  extensionsToTreatAsEsm: ['.ts'],
  transform: { '^.+\\.ts$': '@swc/jest' },
  moduleNameMapper: {
    '^@gagyeboo/shared$': '<rootDir>/../../packages/shared/src/index.ts',
    '^@gagyeboo/shared/schema$': '<rootDir>/../../packages/shared/src/db/schema/index.ts',
    '^@gagyeboo/shared/ledger$': '<rootDir>/../../packages/shared/src/ledger/index.ts',
    '^(\\.{1,2}/.*)\\.js$': '$1',
  },
  globalSetup: '<rootDir>/test/global-setup.ts',
  setupFiles: ['<rootDir>/test/env.ts'],
}
