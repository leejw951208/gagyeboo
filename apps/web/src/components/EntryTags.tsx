import type { CategoryMap, MonthEntry } from '@gagyeboo/shared/ledger'
import { amountKind } from '../lib/amountKind'
import { fromLiveRule } from '../lib/occurrence'
import { isPendingEntry } from '../lib/pending'
import { OwnerTag } from './OwnerTag'

interface Props {
  entry: MonthEntry
  categories: CategoryMap
  /** 지금 있는 반복 항목 id. 반복 항목이 지워져 연결만 남은 내역에는 '자동' 표시를 하지 않는다 */
  ruleIds: ReadonlySet<string>
}

/** 내역의 표시: 몫(공용은 빼고)·예정·보내기 전·자동·합계에 안 넣음. 목록과 검색 결과가 같이 쓴다 */
export function EntryTags({ entry, categories, ruleIds }: Props) {
  const pending = isPendingEntry(entry) ? entry.pending : null
  return (
    <>
      <OwnerTag owner={entry.owner} />
      {entry.planned ? (
        <span className="tag tag-planned">예정</span>
      ) : pending ? (
        // 거절된 것은 빨갛게(문구는 줄을 누르면 나오는 시트와 내역 칸 위 안내에)
        <span className="tag tag-pending" data-failed={pending.error !== null}>
          보내기 전
        </span>
      ) : (
        fromLiveRule(entry, ruleIds) && <span className="tag">자동</span>
      )}
      {amountKind(entry, categories) === 'excluded' && <span className="tag">합계에 안 넣음</span>}
    </>
  )
}
