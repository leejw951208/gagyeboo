import { SHARED_OWNER, ownerLabel, type Owner } from '@gagyeboo/shared/ledger'
import { usePeople } from '../data/queries'

/**
 * 내역 줄의 몫 표시. 사람 몫만 보이고 공용은 보이지 않는다(대부분이 공용일 때 조용하게).
 * 내역 목록·달력 날짜 내역·검색(TransactionRow)과 휴지통, 반복 항목 목록이 같이 쓴다
 */
export function OwnerTag({ owner }: { owner: Owner }) {
  const label = ownerLabel(owner, usePeople())
  if (owner === SHARED_OWNER || label === '') return null
  return <span className="tag tag-owner">{label}</span>
}
