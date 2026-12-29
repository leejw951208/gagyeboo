import type { Category } from '@gagyeboo/shared/ledger'

interface Props {
  /** 이 지출만 합계 제외로 체크했는지 */
  checked: boolean
  /** 고른 분류. 이미 합계 제외면 체크가 켜진 채 잠기고 안내를 보인다 */
  category: Category | undefined
  onChange: (checked: boolean) => void
}

/** 지출 1건 합계 제외 체크. 기록 시트와 붙여넣기 카드가 지출일 때 같이 쓴다(저장할 값은 lib/entryInput entryExclude) */
export function ExcludeCheck({ checked, category, onChange }: Props) {
  const byCategory = category?.excludeFromTotal === true
  return (
    <div className="exclude-check">
      <label>
        <input
          type="checkbox"
          checked={byCategory || checked}
          disabled={byCategory}
          onChange={(e) => onChange(e.target.checked)}
        />
        <span>지출 합계에 넣지 않기</span>
      </label>
      {byCategory && <p className="exclude-note">{category.name} 카테고리는 늘 합계에 넣지 않아요</p>}
    </div>
  )
}
