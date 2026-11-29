import { BadRequestException, type PipeTransform } from '@nestjs/common'

/**
 * 검증 스키마가 갖춰야 할 모양. 공통 패키지의 zod 스키마가 여기에 맞는다.
 * zod를 직접 의존하지 않아, 공통 패키지와 같은 zod 하나만 쓰게 된다(한국어 문구 설정 포함)
 */
export interface Schema<T> {
  safeParse(
    value: unknown,
  ): { success: true; data: T } | { success: false; error: { issues: { message: string }[] } }
}

/** 공통 패키지의 zod 스키마로 요청을 검증한다. 실패하면 첫 오류 문구로 400 */
export class ZodValidationPipe<T> implements PipeTransform<unknown, T> {
  constructor(private readonly schema: Schema<T>) {}

  transform(value: unknown): T {
    const result = this.schema.safeParse(value)
    if (!result.success) {
      throw new BadRequestException(result.error.issues[0]?.message ?? '요청을 확인하세요.')
    }
    return result.data
  }
}
