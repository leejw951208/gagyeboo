import { PERSON_NAME_MAX, activePeople, type Person } from '@gagyeboo/shared/ledger'
import { useEffect, useId, useRef, useState, type FormEvent } from 'react'
import { useCreatePerson, useUpdatePerson } from '../data/queries'
import { CheckIcon, PencilIcon, TrashIcon } from './icons'

interface Props {
  /** 뺀 사람도 함께 받는다 */
  people: readonly Person[]
  onClose: () => void
}

/**
 * 사람 관리: 추가, 이름 바꾸기, 목록에서 빼기, 다시 추가.
 * 빼도 그 사람 몫의 기록은 그대로 두고, 새 내역에서 고를 수 없게만 한다. 공용은 늘 있어 여기 두지 않는다
 */
export function PeopleManager({ people, onClose }: Props) {
  const dialogRef = useRef<HTMLDialogElement>(null)
  const ids = useId()
  // 고치거나 빼는 줄. 한 번에 한 줄만
  const [open, setOpen] = useState<{ id: string; kind: 'edit' | 'hide' } | null>(null)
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

  function toggle(person: Person, kind: 'edit' | 'hide') {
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
            const hiding = open?.id === person.id && open.kind === 'hide'
            const formId = `${ids}-edit-${person.id}`
            return (
              <li
                key={person.id}
                className="category-item"
                // 고치는 줄에서 Escape는 시트가 아니라 그 줄만 닫는다
                onKeyDown={(event) => {
                  if (event.key !== 'Escape' || !(editing || hiding)) return
                  event.preventDefault()
                  event.stopPropagation()
                  toggle(person, open.kind)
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
                    aria-label={`${person.name} 목록에서 빼기`}
                    aria-expanded={hiding}
                    onClick={() => toggle(person, 'hide')}
                  >
                    <TrashIcon />
                  </button>
                )}
                {hiding && (
                  <div className="category-delete">
                    <p className="category-delete-question">
                      목록에서 뺄까요? 지난 기록은 그대로 남고, 예산에는 이번 달까지만 보여요.
                    </p>
                    <div className="category-delete-actions">
                      <button
                        type="button"
                        className="category-delete-confirm"
                        disabled={update.isPending}
                        onClick={() => save(person.id, { hidden: true })}
                      >
                        빼기
                      </button>
                      <button type="button" className="category-action" onClick={() => setOpen(null)}>
                        취소
                      </button>
                    </div>
                  </div>
                )}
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
