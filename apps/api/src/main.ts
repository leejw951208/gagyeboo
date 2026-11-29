import 'reflect-metadata'
import { Logger } from '@nestjs/common'
import { NestFactory } from '@nestjs/core'
import type { NestExpressApplication } from '@nestjs/platform-express'
import { AppModule } from './app.module.js'
import { port } from './config.js'
import { APP_OPTIONS, configureApp } from './configure-app.js'

async function bootstrap() {
  const app = await NestFactory.create<NestExpressApplication>(AppModule, APP_OPTIONS)
  configureApp(app)
  // 집 와이파이의 다른 기기(폰)도 들어올 수 있게 모든 주소에서 받는다
  await app.listen(port(), '0.0.0.0')
  Logger.log(`http://localhost:${port()}/api 에서 실행 중`, 'Bootstrap')
}

void bootstrap()
