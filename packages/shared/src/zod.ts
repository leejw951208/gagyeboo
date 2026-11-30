import { z } from 'zod'

// 기본 검증 문구를 한국어로. 필드마다 정한 문구(분류 이름 등)가 있으면 그것이 먼저다.
// 공통 패키지를 쓰는 쪽(web·api)이 모두 같은 zod를 쓰므로 한 번만 설정하면 된다
z.config(z.locales.ko())
