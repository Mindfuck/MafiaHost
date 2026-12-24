import { tr } from './i18n'
import { Select } from './Select'
import { useEffect, useRef, useState } from 'react'
import { Check, NotebookPen, Trash2, X } from 'lucide-react'
import {
  claims,
  nights,
  opinions,
  reactions,
  reactionLabels,
  roles,
  statuses,
  type View,
  type Action,
} from '../../shared/model'
import { Reaction } from './Insignia'

type Act = (type: string, extra?: Omit<Action, 'type'>) => void
const names = (ns: number[]) => ns.map((n) => '№' + n).join(' · ')
function TargetList({ v, selected, set }: { v: View; selected: number[]; set: (ns: number[]) => void }) {
  return (
    <div className="group-select">
      {v.players
        .filter((p) => p.seat)
        .map((p) => (
          <button
            type="button"
            key={p.seat}
            title={p.name}
            aria-pressed={selected.includes(p.seat)}
            onClick={() =>
              set(
                selected.includes(p.seat)
                  ? selected.filter((n) => n !== p.seat)
                  : [...selected, p.seat].sort((a, b) => a - b),
              )
            }
          >
            №{p.seat}
          </button>
        ))}
    </div>
  )
}
export function Claims({ v, act, close }: { v: View; act: Act; close: () => void }) {
  const [selected, set] = useState<number[]>([])
  const privateTeam = nights.includes(v.phase)
  const menu = useRef<HTMLDivElement>(null)
  useEffect(() => {
    function dismiss(e: PointerEvent) {
      if (
        e.target instanceof Element &&
        !menu.current?.contains(e.target) &&
        !e.target.closest('[aria-controls="claims"]')
      )
        close()
    }
    function esc(e: KeyboardEvent) {
      if (e.key === 'Escape') close()
    }
    document.addEventListener('pointerdown', dismiss)
    document.addEventListener('keydown', esc)
    return () => {
      document.removeEventListener('pointerdown', dismiss)
      document.removeEventListener('keydown', esc)
    }
  }, [close])
  return (
    <div className="claims box" id="claims" data-private={privateTeam || undefined} ref={menu}>
      <div className="row between">
        <strong>{tr('Заявити')}</strong>
        {!!selected.length && <b>{names(selected)}</b>}
        <button className="close-claims" aria-label={tr('Закрити реакції')} onClick={close}>
          <X />
        </button>
      </div>
      <small>
        {privateTeam
          ? tr('Нічна заява. Бачать лише живі мафіозі та Дон.')
          : tr('Натисніть для заяви про себе або оберіть номери інших. Бачать усі.')}
      </small>
      <TargetList {...{ v, selected, set }} />
      <div className="claim-items">
        {[...claims, ...Object.values(opinions), ...reactions].map((value) => (
          <button
            key={value}
            title={tr(reactionLabels[value])}
            aria-label={tr(reactionLabels[value])}
            className={tr(reactionLabels[value]) ? 'emotion' : undefined}
            onClick={() => {
              act(privateTeam ? 'teamReact' : 'react', { value, targets: selected })
              close()
            }}
          >
            <Reaction value={value} />
          </button>
        ))}
      </div>
    </div>
  )
}
type Entry = { stamp: string; group: number[]; body: string }
export function Notebook({ v }: { v: View }) {
  const key = 'notebook-' + v.id + '-' + (v.players.find((p) => p.seat === v.me)?.mediaSeat ?? v.me)
  const [items, update] = useState<Entry[]>(() => {
    try {
      return JSON.parse(localStorage.getItem(key) || '[]')
    } catch {
      return []
    }
  })
  const [draft, write] = useState('')
  const [selected, set] = useState<number[]>([])
  const [error, warn] = useState(false)
  function save(next: Entry[]) {
    try {
      localStorage.setItem(key, JSON.stringify(next))
      warn(false)
    } catch {
      warn(true)
    }
    update(next)
  }
  const stamp =
    v.phase === 'LOBBY' ? tr('Лобі') : v.phase === 'DEAL' ? tr('Роздача') : tr('День ') + v.day
  return (
    <div className="journal" data-private>
      <small>{tr('Лише в цьому браузері. Виберіть один номер або команду.')}</small>
      <TargetList {...{ v, selected, set }} />
      <textarea
        maxLength={1200}
        placeholder={tr('Що помітили за столом?')}
        value={draft}
        onChange={(e) => write(e.target.value)}
      />
      <button
        className="primary"
        disabled={!draft.trim()}
        onClick={() => {
          save([{ stamp, group: selected, body: draft.trim() }, ...items])
          write('')
          set([])
        }}
      >
        <NotebookPen />
        {tr('Записати · ')}
        {stamp}
      </button>
      {error && (
        <small role="alert">{tr('Немає місця в браузері. Збережіть текст перед закриттям.')}</small>
      )}
      {[...new Set(items.map((e) => e.stamp))].map((label) => (
        <section key={label}>
          <h3>{label}</h3>
          {items.map(
            (e, i) =>
              e.stamp === label && (
                <article key={i}>
                  <button
                    title={tr('Видалити запис')}
                    onClick={() => save(items.filter((x) => x !== e))}
                  >
                    <Trash2 />
                  </button>
                  <strong>{names(e.group)}</strong>
                  <p>{e.body}</p>
                </article>
              ),
          )}
        </section>
      ))}
    </div>
  )
}
export function Restore({ v, act }: { v: View; act: Act }) {
  const draft = v.restore!
  const players = v.players.filter((p) => p.seat)
  const [phase, choose] = useState('DAY')
  const ready =
    players.length >= 2 && players.every((p) => draft.assignments[p.mediaSeat ?? p.seat]?.role)
  return (
    <div className="restore" data-private>
      <small>
        {tr(
          'Запросіть усіх гравців. Ролі й статуси залишаться приватними до підтвердження. Номер міняє місцями двох учасників.',
        )}
      </small>
      <div className="row wrapline">
        <label>
          {tr('День')}
          <input
            key={draft.day}
            type="number"
            defaultValue={draft.day}
            min={1}
            max={999}
            onBlur={(e) => {
              if (e.target.validity.valid && +e.target.value)
                act('restoreDay', { value: +e.target.value })
              else e.target.value = String(draft.day)
            }}
          />
        </label>
        <label>
          {tr('Почати з')}
          <Select value={phase} onChange={(e) => choose(e.target.value)}>
            <option value="DAY">{tr('Обговорення')}</option>
            <option value="MAFIA">{tr('Наступної ночі')}</option>
          </Select>
        </label>
        <label>
          {tr('Перший промовець')}
          <Select
            value={draft.first || 0}
            onChange={(e) => act('restoreFirst', { seat: +e.target.value || undefined })}
          >
            <option value="0">{tr('За номером')}</option>
            {players.map((p) => (
              <option value={p.seat} key={p.seat}>
                №{p.seat} · {p.name}
              </option>
            ))}
          </Select>
        </label>
      </div>
      {players.map((p) => {
        const seat = p.seat,
          a = draft.assignments[p.mediaSeat ?? seat]
        return (
          <div key={p.mediaSeat ?? seat} className="restore-row">
            <strong>{p.name}</strong>
            <Select
              aria-label={tr('Місце ') + p.name}
              value={seat}
              onChange={(e) => act('swap', { seat, target: +e.target.value })}
            >
              {Array.from({ length: v.settings.seats }, (_, i) => (
                <option key={i} value={i + 1}>
                  №{i + 1}
                </option>
              ))}
            </Select>
            <Select
              aria-label={tr('Роль ') + p.name}
              value={a?.role ?? ''}
              onChange={(e) => act('restoreRole', { seat, value: e.target.value })}
            >
              <option disabled value="">
                {tr('Роль…')}
              </option>
              {Object.entries(roles).map(([k, r]) => (
                <option key={k} value={k}>
                  {tr(r)}
                </option>
              ))}
            </Select>
            <Select
              aria-label={tr('Статус ') + p.name}
              value={a?.status ?? 'ALIVE'}
              onChange={(e) => act('restoreStatus', { seat, value: e.target.value })}
            >
              {Object.entries(statuses)
                .filter(([k]) => k !== 'LEFT')
                .map(([k, r]) => (
                  <option key={k} value={k}>
                    {tr(r)}
                  </option>
                ))}
            </Select>
          </div>
        )
      })}
      <button
        className="primary"
        disabled={!ready}
        onClick={() => {
          if (confirm(tr('Закрити лобі та відновити гру з цими ролями й статусами?')))
            act('restoreStart', { value: phase })
        }}
      >
        <Check />
        {tr('Підтвердити відновлення')}
      </button>
    </div>
  )
}
