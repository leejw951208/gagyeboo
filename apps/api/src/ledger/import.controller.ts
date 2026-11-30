import { Body, Controller, Post } from '@nestjs/common'
import { type ImportLedgerBody, importLedgerSchema } from '@gagyeboo/shared'
import { ZodValidationPipe } from '../common/zod-validation.pipe.js'
import { LedgerService } from './ledger.service.js'

/** 옛 기록 가져오기 경로. 본문 한도를 따로 둔다(configure-app.ts) */
export const IMPORT_PATH = '/api/import'

/**
 * 옛 기록 가져오기: 이 기기 브라우저 저장소에 있던 장부를 서버로 한 번 옮긴다.
 * 서버 장부에 내역(휴지통 포함)·반복·분배가 없을 때만 받고(아니면 409), 분류까지 통째로 바꾼다.
 * 모든 id는 새 uuid로 바뀌고 참조는 이어진다(장부 코어 importState). 규칙에 맞지 않는 장부는 400
 */
@Controller('import')
export class ImportController {
  constructor(private readonly ledger: LedgerService) {}

  /** 넣은 개수(분류·내역·반복·분배)를 돌려준다. 내역은 휴지통에 있던 것도 센다 */
  @Post()
  importLedger(@Body(new ZodValidationPipe(importLedgerSchema)) body: ImportLedgerBody) {
    return this.ledger.run((l) => l.importState(body))
  }
}
