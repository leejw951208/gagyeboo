import { SetMetadata } from '@nestjs/common'

/** 읽기만 하는 요청 표시의 메타데이터 키 */
export const READ_ONLY = 'gagyeboo:read-only'

/**
 * 본문을 보내느라 POST지만 장부를 바꾸지 않는 요청(붙여넣기 초안 맞춰 보기).
 * 성공해도 변경 알림(SSE)을 보내지 않는다(ChangesInterceptor)
 */
export const ReadOnly = () => SetMetadata(READ_ONLY, true)
