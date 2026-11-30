import 'reflect-metadata'
import { Logger } from '@nestjs/common'
import { NestFactory } from '@nestjs/core'
import type { NestExpressApplication } from '@nestjs/platform-express'
import { AppModule } from './app.module.js'
import { databaseUrl, migrationsDir, port, runMigrationsOnStart, webDist } from './config.js'
import { APP_OPTIONS, configureApp } from './configure-app.js'
import { runMigrations } from './db/migrate.js'

async function bootstrap() {
  // 실사용 컨테이너는 켜질 때 표를 맞춘다. 앱을 만들기 전에 해야 켜질 때의 반복 회차 채우기가 새 표를 본다
  if (runMigrationsOnStart()) {
    await runMigrations(databaseUrl())
    Logger.log(`마이그레이션 적용 완료(${migrationsDir()})`, 'Bootstrap')
  }
  const app = await NestFactory.create<NestExpressApplication>(AppModule, APP_OPTIONS)
  const web = webDist()
  configureApp(app, { webDist: web })
  // 집 와이파이의 다른 기기(폰)도 들어올 수 있게 모든 주소에서 받는다
  await app.listen(port(), '0.0.0.0')
  Logger.log(`http://localhost:${port()}/api 에서 실행 중`, 'Bootstrap')
  if (web) Logger.log(`화면: http://localhost:${port()}/ (${web})`, 'Bootstrap')
}

void bootstrap()
