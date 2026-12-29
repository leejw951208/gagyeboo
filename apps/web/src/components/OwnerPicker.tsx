import { OWNER_DISPLAY_ORDER, OWNER_LABELS, type Owner } from '@gagyeboo/shared/ledger'
import { useId } from 'react'

interface Props {
  /** 라디오 묶음 이름. 한 화면에 여러 개(붙여넣기 카드)면 카드마다 다르게 */
  name: string
  value: Owner
  onChange: (owner: Owner) => void
}

/** '누구 몫' 고르기(공용 · 진우 · 이서). 기록 시트의 유형 아래와 붙여넣기 초안 카드에 둔다 */
export function OwnerPicker({ name, value, onChange }: Props) {
  const labelId = useId()
  return (
    <div className="owner-field">
      <span id={labelId} className="field-label">
        누구 몫
      </span>
      <div className="owner-toggle" role="radiogroup" aria-labelledby={labelId}>
        {OWNER_DISPLAY_ORDER.map((owner) => (
          <label key={owner} className="owner-option">
            <input
              type="radio"
              name={name}
              value={owner}
              checked={value === owner}
              onChange={() => onChange(owner)}
            />
            <span>{OWNER_LABELS[owner]}</span>
          </label>
        ))}
      </div>
    </div>
  )
}
