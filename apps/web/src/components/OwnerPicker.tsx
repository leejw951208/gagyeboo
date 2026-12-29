import { ownerChoices, ownerLabel, type Owner } from '@gagyeboo/shared/ledger'
import { useId, useState } from 'react'
import { usePeople } from '../data/queries'

interface Props {
  /** 라디오 묶음 이름. 한 화면에 여러 개(붙여넣기 카드)면 카드마다 다르게 */
  name: string
  value: Owner
  onChange: (owner: Owner) => void
}

/** '누구 몫' 고르기(공용, 사람들). 기록 시트의 유형 아래와 붙여넣기 초안 카드에 둔다 */
export function OwnerPicker({ name, value, onChange }: Props) {
  const people = usePeople()
  // 뺀 사람 몫의 내역을 고칠 때는 그 사람도 고를 수 있게 남긴다
  const [initial] = useState(value)
  const labelId = useId()
  return (
    <div className="owner-field">
      <span id={labelId} className="field-label">
        누구 몫
      </span>
      <div className="owner-toggle" role="radiogroup" aria-labelledby={labelId}>
        {ownerChoices(people, initial).map((owner) => (
          <label key={owner} className="owner-option">
            <input
              type="radio"
              name={name}
              value={owner}
              checked={value === owner}
              onChange={() => onChange(owner)}
            />
            <span>{ownerLabel(owner, people)}</span>
          </label>
        ))}
      </div>
    </div>
  )
}
