import { PERSON_NAME_MAX, SHARED_OWNER, activePeople, ownerChoices, ownerLabel, type Person } from '@gagyeboo/shared/ledger'
import { useEffect, useId, useRef, useState, type FormEvent } from 'react'
import { useCreatePerson, useDeletePerson, usePersonReferences, useUpdatePerson } from '../data/queries'
import { CheckIcon, PencilIcon, TrashIcon } from './icons'

type OpenKind = 'edit' | 'remove' | 'delete'

interface Props {
  /** 뺀 사람도 함께 받는다 */
  people: readonly Person[]
  onClose: () => void
}

interface DeletePanelProps {
  person: Person
  people: readonly Person[]
  onCancel: () => void
  onDeleted: () => void
  onError: (message: string) => void
}

/** 완전히 삭제 확인. 그 사람 몫의 기록(휴지통 포함)이 있으면 옮길 몫을 고른다 */
function PersonDeletePanel({ person, people, onCancel, onDeleted, onError }: DeletePanelProps) {
  const ids = useId()
  const references = usePersonReferences(person.id)
  const remove = useDeletePerson()
  const [moveTo, setMoveTo] = useState(SHARED_OWNER)

  if (references.error) {
    return (
      <p className="category-row-error inline-error" role="alert">
        {references.error.message}
      </p>
    )
  }
  if (!references.data) return null
  if (people.length === 1) {
    return (
      <div className="category-delete">
        <p className="category-delete-warning">사람이 한 명은 있어야 해요.</p>
        <div className="category-delete-actions">
          <button type="button" className="category-action" onClick={onCancel}>
            닫기
          </button>
        </div>
      </div>
    )
  }
  const { transactions, trashed, rules } = references.data
  const parts = [
    transactions > 0 && `내역 ${transactions}건`,
    trashed > 0 && `휴지통 내역 ${trashed}건`,
    rules > 0 && `자동 기록 ${rules}개`,
  ].filter(Boolean)
  const used = parts.length > 0

  return (
    <div className="category-delete">
      <p className="category-delete-question">
        {used
          ? `${person.name} 몫의 ${parts.join(', ')}. 누구 몫으로 옮길까요?`
          : `${person.name} 몫의 기록이 없어요. 완전히 삭제할까요?`}
      </p>
      {used && (
        <fieldset className="chips">
          <legend className="sr-only">옮길 몫</legend>
          {ownerChoices(people)
            .filter((owner) => owner !== person.id)
            .map((owner) => (
              <label key={owner} className="chip">
                <input
                  type="radio"
                  name={`${ids}-move-to`}
                  value={owner}
                  checked={moveTo === owner}
                  onChange={() => setMoveTo(owner)}
                />
                <span>{ownerLabel(owner, people)}</span>
              </label>
            ))}
        </fieldset>
      )}
      <p className="category-delete-warning">
        {used ? '예산도 함께 옮겨요. ' : '이 사람의 예산도 없어져요. '}삭제하면 되돌릴 수 없어요.
      </p>
      <div className="category-delete-actions">
        <button
          type="button"
          className="category-delete-confirm"
          disabled={remove.isPending}
          onClick={() =>
            remove.mutate(
              { id: person.id, moveTo: used ? moveTo : null },
              { onSuccess: onDeleted, onError: (err) => onError(err.message) },
            )
          }
        >
          {used ? '옮기고 삭제' : '완전히 삭제'}
        </button>
        <button type="button" className="category-action" onClick={onCancel}>
          취소
        </button>
      </div>
    </div>
  )
}

/**
 * 사람 관리: 추가, 이름 바꾸기, 목록에서 빼기, 다시 추가, 완전히 삭제.
 * 빼도 그 사람 몫의 기록은 그대로 두고, 새 내역에서 고를 수 없게만 한다. 공용은 늘 있어 여기 두지 않는다
 */
export function PeopleManager({ people, onClose }: Props) {
  const dialogRef = useRef<HTMLDialogElement>(null)
  const ids = useId()
  // 고치거나(edit), 빼기·삭제를 고르거나(remove), 완전히 삭제를 확인하는(delete) 줄. 한 번에 한 줄만
  const [open, setOpen] = useState<{ id: string; kind: OpenKind } | null>(null)
  const [draftName, setDraftName] = useState('')
  const [newName, setNewName] = useState('')
  // 오류는 누른 자리 바로 아래에. where는 사람 id 또는 'add'
  const [error, setError] = useState<{ where: string; message: string } | null>(null)
  const create = useCreatePerson()
  const update = useUpdatePerson()

  useEffect(() => {
    const dialog = dialogRef.current
    if (dialog && !dialog.open) dialog.showModal()
  }, [])

  const close = () => dialogRef.current?.close()
  const active = activePeople(people)
  const hidden = people.filter((p) => p.hiddenMonth !== null)

  function toggle(person: Person, kind: OpenKind) {
    setError(null)
    setDraftName(person.name)
    setOpen(open?.id === person.id && open.kind === kind ? null : { id: person.id, kind })
  }

  function save(id: string, patch: { name?: string; hidden?: boolean }) {
    if (update.isPending) return
    setError(null)
    update.mutate(
      { id, patch },
      {
        onSuccess: () => setOpen(null),
        onError: (err) => setError({ where: id, message: err.message }),
      },
    )
  }

  function add(event: FormEvent) {
    event.preventDefault()
    if (create.isPending) return
    setError(null)
    create.mutate(newName, {
      onSuccess: () => setNewName(''),
      onError: (err) => setError({ where: 'add', message: err.message }),
    })
  }

  const deletePanel = (person: Person) =>
    open?.id === person.id &&
    open.kind === 'delete' && (
      <PersonDeletePanel
        person={person}
        people={people}
        onCancel={() => setOpen(null)}
        onDeleted={() => setOpen(null)}
        onError={(message) => setError({ where: person.id, message })}
      />
    )

  const errorAt = (where: string) =>
    error?.where === where && (
      <p className="category-row-error inline-error" role="alert">
        {error.message}
      </p>
    )

  return (
    <dialog
      ref={dialogRef}
      className="sheet"
      aria-labelledby={`${ids}-title`}
      onClose={onClose}
      onClick={(event) => {
        if (event.target === dialogRef.current) close()
      }}
    >
      <div className="sheet-body">
        <header className="sheet-head">
          <h2 id={`${ids}-title`}>사람</h2>
          <button type="button" className="text-button" onClick={close}>
            닫기
          </button>
        </header>
        <p className="people-intro">내역을 적을 때 공용과 여기 있는 사람 중에서 누구 몫인지 골라요.</p>

        <ul className="category-list">
          {active.map((person) => {
            const editing = open?.id === person.id && open.kind === 'edit'
            const removing = open?.id === person.id && open.kind !== 'edit'
            const formId = `${ids}-edit-${person.id}`
            return (
              <li
                key={person.id}
                className="category-item"
                // 고치는 줄에서 Escape는 시트가 아니라 그 줄만 닫는다
                onKeyDown={(event) => {
                  if (event.key !== 'Escape' || !(editing || removing)) return
                  event.preventDefault()
                  event.stopPropagation()
                  setError(null)
                  setOpen(null)
                }}
              >
                {editing ? (
                  <form
                    id={formId}
                    className="category-edit"
                    onSubmit={(event) => {
                      event.preventDefault()
                      save(person.id, { name: draftName })
                    }}
                  >
                    <input
                      autoFocus
                      aria-label={`${person.name} 새 이름`}
                      maxLength={PERSON_NAME_MAX}
                      enterKeyHint="done"
                      autoComplete="off"
                      value={draftName}
                      onChange={(event) => setDraftName(event.target.value)}
                    />
                  </form>
                ) : (
                  <span className="category-name">{person.name}</span>
                )}
                {editing && (
                  <button
                    type="submit"
                    form={formId}
                    className="row-icon"
                    aria-label="저장"
                    disabled={update.isPending}
                  >
                    <CheckIcon />
                  </button>
                )}
                <button
                  type="button"
                  className="row-icon"
                  aria-label={editing ? `${person.name} 수정 취소` : `${person.name} 수정`}
                  aria-expanded={editing}
                  onClick={() => toggle(person, 'edit')}
                >
                  <PencilIcon />
                </button>
                {!editing && (
                  <button
                    type="button"
                    className="row-icon row-icon-danger"
                    aria-label={`${person.name} 빼기·삭제`}
                    aria-expanded={removing}
                    onClick={() => (removing ? setOpen(null) : toggle(person, 'remove'))}
                  >
                    <TrashIcon />
                  </button>
                )}
                {removing && open.kind === 'remove' && (
                  <div className="category-delete">
                    <p className="category-delete-question">
                      목록에서 빼면 지난 기록은 그대로 남고, 예산에는 이번 달까지만 보여요.
                    </p>
                    <div className="category-delete-actions">
                      <button
                        type="button"
                        className="people-hide"
                        disabled={update.isPending}
                        onClick={() => save(person.id, { hidden: true })}
                      >
                        목록에서 빼기
                      </button>
                      <button
                        type="button"
                        className="category-action category-action-danger"
                        onClick={() => toggle(person, 'delete')}
                      >
                        완전히 삭제
                      </button>
                      <button type="button" className="category-action" onClick={() => setOpen(null)}>
                        취소
                      </button>
                    </div>
                  </div>
                )}
                {deletePanel(person)}
                {errorAt(person.id)}
              </li>
            )
          })}
        </ul>

        <form className="category-add" onSubmit={add}>
          <div className="category-add-row">
            <input
              aria-label="추가할 사람 이름"
              placeholder="이름"
              maxLength={PERSON_NAME_MAX}
              enterKeyHint="done"
              autoComplete="off"
              value={newName}
              onChange={(event) => setNewName(event.target.value)}
            />
            <button type="submit" disabled={create.isPending}>
              추가
            </button>
          </div>
          {errorAt('add')}
        </form>

        {hidden.length > 0 && (
          <section aria-labelledby={`${ids}-hidden`}>
            <h3 id={`${ids}-hidden`} className="people-hidden-title">
              목록에서 뺀 사람
            </h3>
            <ul className="category-list">
              {hidden.map((person) => (
                <li key={person.id} className="category-item">
                  <span className="category-name">{person.name}</span>
                  <button
                    type="button"
                    className="category-action category-action-accent"
                    disabled={update.isPending}
                    onClick={() => save(person.id, { hidden: false })}
                  >
                    다시 추가
                  </button>
                  <button
                    type="button"
                    className="row-icon row-icon-danger"
                    aria-label={`${person.name} 완전히 삭제`}
                    aria-expanded={open?.id === person.id}
                    onClick={() => toggle(person, 'delete')}
                  >
                    <TrashIcon />
                  </button>
                  {deletePanel(person)}
                  {errorAt(person.id)}
                </li>
              ))}
            </ul>
          </section>
        )}
      </div>
    </dialog>
  )
}
