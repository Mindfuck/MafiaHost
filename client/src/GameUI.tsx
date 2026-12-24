import { tr, gameText } from './i18n'
import { useEffect, useRef, useState, type PointerEvent as ReactPointer } from 'react'
import { settleOverlay } from './Noir'
import { Check, Plus, ScanEye, Sunrise, Trophy, X } from 'lucide-react'
import {
  marks,
  passLabel,
  statuses,
  alive,
  roles,
  phases,
  phaseLabel,
  nights,
  type Mark,
  type Act,
  type View,
  type Settings,
} from '../../shared/model'
import { SymbolForRole } from './Insignia'
import { Modal } from './main'
import { Select } from './Select'

export function Composition({ v, act, close }: { v: View; act: Act; close: () => void }) {
  const [counts, set] = useState(v.settings.roles)
  const total = Object.values(counts).reduce((a, b) => a + b, 0)
  const mob = counts.mafia + counts.don
  const valid = total <= v.settings.seats && mob > 0 && mob * 2 < v.settings.seats
  return (
    <div className="editor">
      <div className="row between">
        <b>
          {tr('За столом ')}
          {v.players.length - 1}
          {tr(' з ')}
          {v.settings.seats}
        </b>
        <button disabled={v.settings.seats >= 15} onClick={() => act('addSeat')}>
          <Plus />
          {tr('Додати місце')}
        </button>
      </div>
      <small>
        {tr(
          'Щоб прибрати вільне місце, натисніть мінус на його картці. Для зміни номера перетягніть гравця на інше місце.',
        )}
      </small>
      <div className="deck-counts">
        {(Object.keys(counts) as (keyof Settings['roles'])[]).map((key) => (
          <label key={key}>
            <span>
              <SymbolForRole role={key} />
              {tr(roles[key])}
            </span>
            <Select
              aria-label={tr(roles[key])}
              value={counts[key]}
              onChange={(e) => set({ ...counts, [key]: Number(e.target.value) })}
            >
              {Array.from({ length: key === 'mafia' ? 8 : 2 }, (_, n) => (
                <option key={n} value={n}>
                  {n}
                </option>
              ))}
            </Select>
          </label>
        ))}
      </div>
      {valid ? (
        <small>
          {tr('Решта учасників отримають мирні ролі. Для цього складу потрібно щонайменше')}{' '}
          {Math.max(4, total, 2 * mob + 1)}
          {tr(' гравців.')}
        </small>
      ) : (
        <small role="alert">
          {tr(
            'Перевірте кількість місць. Потрібен хоча б один мафіозі або Дон, а разом їх має бути менше половини.',
          )}
        </small>
      )}
      <button
        className="primary"
        disabled={!valid}
        onClick={() => {
          act('composition', { roles: counts })
          close()
        }}
      >
        <Check />
        {tr('Зберегти склад')}
      </button>
    </div>
  )
}

export function SwapRoles({
  v,
  seat,
  act,
  close,
}: {
  v: View
  seat: number
  act: Act
  close: () => void
}) {
  return (
    <label>
      {tr('Обміняти карти з гравцем')}
      <Select
        value=""
        onChange={(e) => {
          if (e.target.value) {
            act('swapRoles', { seat, target: +e.target.value })
            close()
          }
        }}
      >
        <option value="">{tr('Оберіть карту…')}</option>
        {v.players
          .filter((p) => v.draft?.includes(p.seat) && p.seat !== seat && p.role)
          .map((p) => (
            <option key={p.seat} value={p.seat}>
              №{p.seat} · {p.name} · {tr(roles[p.role!])}
            </option>
          ))}
      </Select>
    </label>
  )
}

export function MarkPicker({
  v,
  seat,
  mark,
  save,
  close,
}: {
  v: View
  seat: number
  mark?: Mark
  save: (r: Mark) => void
  close: () => void
}) {
  return (
    <Modal title={tr('Моя позначка · №') + seat} close={close}>
      <div className="mark-options" data-private>
        {(Object.keys(marks) as Mark[])
          .filter(
            (r) =>
              !(r in roles) ||
              r === 'civil' ||
              v.settings.roles[r as keyof Settings['roles']] > 0 ||
              v.restored,
          )
          .map((r) => (
            <button
              key={r}
              aria-label={tr('Позначити №') + seat + ' · ' + tr(marks[r])}
              aria-pressed={mark === r}
              className={mark === r ? 'chosen' : ''}
              onClick={() => {
                save(r)
                close()
              }}
            >
              <SymbolForRole role={r} />
              <span>{tr(marks[r])}</span>
            </button>
          ))}
      </div>
      {mark && (
        <button
          className="clear-mark"
          onClick={() => {
            save(mark)
            close()
          }}
        >
          {tr('Зняти позначку')}
        </button>
      )}
    </Modal>
  )
}

// Use the same gesture for touch and mouse. Numbers move only in the lobby,
// while an unconfirmed automatic deal swaps cards without moving people.
export function useSeatDrag(v: View, act: Act) {
  const drag = useRef<
    { pointer: number; from: number; x: number; y: number; moving: boolean; phase: string } | undefined
  >(undefined)
  const suppress = useRef(false)
  const [hover, set] = useState<{ from: number; to: number }>()
  const valid = (seat: number) =>
    v.user === 'host' &&
    seat > 0 &&
    (v.phase === 'LOBBY' || (v.phase === 'DEAL' && v.draft?.includes(seat)))
  const at = (e: ReactPointer) =>
    Number(
      document.elementFromPoint(e.clientX, e.clientY)?.closest<HTMLElement>('[data-seat]')?.dataset.seat,
    )
  function cancel() {
    drag.current = undefined
    set(undefined)
  }
  useEffect(cancel, [v.phase])
  return {
    hover,
    gestures: {
      onPointerDown(e: ReactPointer<HTMLDivElement>) {
        suppress.current = false
        const from = at(e)
        if (
          !e.isPrimary ||
          e.button !== 0 ||
          !valid(from) ||
          !v.players.some((p) => p.seat === from) ||
          (e.target as Element).closest('button,select,input,a')
        )
          return
        drag.current = {
          pointer: e.pointerId,
          from,
          x: e.clientX,
          y: e.clientY,
          moving: false,
          phase: v.phase,
        }
      },
      onPointerMove(e: ReactPointer<HTMLDivElement>) {
        const d = drag.current
        if (!d || e.pointerId !== d.pointer) return
        if (!d.moving && Math.hypot(e.clientX - d.x, e.clientY - d.y) < 9) return
        if (!d.moving) {
          d.moving = true
          e.currentTarget.setPointerCapture(e.pointerId)
          suppress.current = true
        }
        const to = at(e)
        if (to !== hover?.to) set({ from: d.from, to: valid(to) ? to : 0 })
      },
      onPointerUp(e: ReactPointer<HTMLDivElement>) {
        const d = drag.current
        if (!d || e.pointerId !== d.pointer) return
        cancel()
        const to = at(e)
        if (d.moving && d.phase === v.phase && valid(to) && d.from !== to)
          act(v.phase === 'LOBBY' ? 'swap' : 'swapRoles', { seat: d.from, target: to })
      },
      onClickCapture(e: React.MouseEvent) {
        if (suppress.current && e.detail) {
          suppress.current = false
          e.stopPropagation()
        }
      },
      onPointerCancel: cancel,
    },
  }
}

function Confirmed({ v }: { v: View }) {
  const [expired, hide] = useState(false)
  const choice = v.confirmed!
  const left = 3600 - Math.max(0, v.serverTime - choice.at)
  useEffect(() => {
    const timer = setTimeout(() => hide(true), Math.max(0, left))
    return () => clearTimeout(timer)
  }, [left])
  if (expired || left <= 0) return null
  return (
    <div
      className={'decision-flash' + (v.settings.effects ? ' animate' : '')}
      data-private
      role="status"
    >
      <span>
        {tr('Ведучий підтвердив · ')}
        {tr(phases[choice.phase])}
      </span>
      <strong>
        {choice.actors.map((n) => '№' + n).join(', ')} →{' '}
        {choice.target ? '№' + choice.target : tr(passLabel(choice.phase))}
      </strong>
    </div>
  )
}

function MorningReport({ v, reported }: { v: View; reported: () => void }) {
  const victims = v.sunrise!.victims
  return (
    <section
      ref={settleOverlay}
      className="morning-report"
      role="status"
      aria-live="polite"
      onAnimationEnd={(event) => {
        if (event.target === event.currentTarget && event.animationName === 'wake-notice') reported()
      }}
    >
      <div>
        <span>
          <Sunrise />
          {tr(' Місто прокидається · День ')}
          {v.day}
        </span>
        <strong>{victims.length ? tr('Вбито вночі') : tr('Ніч минула без втрат')}</strong>
        {victims.map((seat) => (
          <b key={seat} data-private>
            №{seat} · {v.players.find((p) => p.seat === seat)?.name}
          </b>
        ))}
      </div>
    </section>
  )
}

export function HostInspection({ v }: { v: View }) {
  const x = v.inspection
  if (v.user !== 'host' || v.phase !== 'CHECK' || !x) return null
  return (
    <section className="inspection" role="status" data-private>
      <ScanEye />
      <span>
        {tr('Ведучий підтвердив · ')}
        {tr(phases[x.phase])} · №{x.actor} → №{x.target}
      </span>
      <strong>{tr(x.result)}</strong>
    </section>
  )
}

export function Announcement({
  v,
  morning,
  reported,
  now,
}: {
  v: View
  morning: boolean
  reported: () => void
  now: number
}) {
  const night = nights.includes(v.phase)
  const dark = night || v.phase === 'WAKE'
  const active =
    v.user === 'host' ||
    v.actors.includes(v.me) ||
    v.blockedActors.includes(v.me) ||
    (v.user === 'broadcast' && v.settings.obsNight)
  // Retain the transition for its whole animation, including clock ticks.
  const key = [v.phase, v.speaker, v.meeting, v.nightNumber, v.day].join('-')
  // A nomination interrupts the banner, but the speaker's turn has not changed.
  // Remember this even if the host withdraws the nomination before it fades.
  const announced = v.phase === 'SPEECH' && v.notice?.actor === v.speaker
  const [entry, update] = useState({ key, dark, change: false, announced })
  if (entry.key !== key) update({ key, dark, change: dark !== entry.dark, announced })
  else if (announced && !entry.announced) update({ ...entry, announced })
  if (v.notice && now < v.notice.at + 3600) {
    const { actor, target } = v.notice
    return (
      <section className="decision-flash nomination-flash" key={v.notice.at} role="status">
        <span>
          {tr('Підозра від гравця №')}
          {actor}
        </span>
        <strong data-private>
          {tr('Виставлено №')}
          {target} · {v.players.find((p) => p.seat === target)?.name}
        </strong>
      </section>
    )
  }
  if (v.phase === 'BUZZ')
    return v.buzzAt && now < v.buzzAt + 3600 ? (
      <section
        ref={settleOverlay}
        className="announcement buzz-announcement"
        role="status"
        key={v.buzzAt}
      >
        <span>
          <small>{tr('Ведучий надав час на балаган')}</small>
          {tr('60 секунд')}
        </span>
      </section>
    ) : null
  if (morning && v.phase !== 'SPEECH') return <MorningReport v={v} reported={reported} />
  // The public result replaces the generic daybreak transition.
  if (v.sunrise && ['DAWN', 'DAY'].includes(v.phase)) return null
  if (v.phase === 'CHECK' && v.inspection) return null
  if (v.blocked && v.blockedActors.includes(v.me)) return null
  if (v.confirmed) return <Confirmed key={v.confirmed.at} v={v} />
  if (
    entry.announced ||
    !v.settings.effects ||
    ['LOBBY', 'GAME_OVER', 'VOTE', 'RESULTS', 'DECIDE'].includes(v.phase) ||
    (night && !active && !entry.change)
  )
    return null
  const role =
    v.user === 'play' &&
    v.phase === 'NIGHT_START' &&
    v.intro &&
    entry.change &&
    v.players.find((p) => p.seat === v.me)?.role
  const period = entry.change
    ? dark
      ? tr('Настає ніч ') + (v.nightNumber || v.day)
      : tr('Настає день ') + v.day
    : ''
  const sole =
    v.user === 'broadcast' && v.phase === 'EXCLUSION' && v.players.find((p) => p.seat === v.nominees[0])
  const title = sole
    ? '№' + sole.seat + (sole.immune ? tr(' · Імунітет') : tr(' · Єдиний підозрюваний'))
    : night && !active
      ? ''
      : gameText(phaseLabel(v))
  return (
    <div
      key={key}
      ref={settleOverlay}
      className={'announcement' + (entry.change ? (dark ? ' nightfall' : ' daybreak') : '')}
      aria-hidden="true"
    >
      <span>
        {period && <small>{period}</small>}
        {title}
        {role && (
          <b data-private data-role={role}>
            <SymbolForRole role={role} />
            {tr('Ваша роль · ')}
            {tr(roles[role])}
          </b>
        )}
      </span>
    </div>
  )
}

export function Finale({ v, act }: { v: View; act: Act }) {
  const [localOpen, set] = useState(true)
  const obs = v.user === 'broadcast'
  const host = v.user === 'host'
  const dismiss = () => {
    if (!host && !obs) set(false)
  }
  useEffect(() => {
    if (v.user !== 'play' || !localOpen || !v.obsFinale) return
    const key = (e: KeyboardEvent) => {
      if (e.key === 'Escape') set(false)
    }
    window.addEventListener('keydown', key)
    return () => window.removeEventListener('keydown', key)
  }, [v.user, localOpen, v.obsFinale])
  if (!v.obsFinale || !localOpen) return null
  return (
    <div className="cover finale" onClick={dismiss}>
      <section
        className={'box victor ' + (v.settings.effects ? 'animate' : '')}
        role="dialog"
        aria-label={tr('Гру завершено')}
        onClick={(e) => e.stopPropagation()}
      >
        <Trophy />
        <h1>{tr(v.winner ?? '')}</h1>
        <div className="final-roster" data-private>
          {v.players.map((p) => {
            const role = v.finaleRoles?.[p.seat]
            if (!role) return null
            return (
              <div key={p.seat} data-role={role}>
                <span>
                  №{p.seat} · {p.name}
                  {!alive(p) && <small>{tr(statuses[p.status])}</small>}
                </span>
                <b>
                  <SymbolForRole role={role} />
                  {tr(roles[role])}
                </b>
              </div>
            )
          })}
        </div>
        {!obs && (
          <button autoFocus onClick={host ? () => act('discussion') : dismiss}>
            <X />
            {host ? tr('До обговорення') : tr('Показати стіл')}
          </button>
        )}
      </section>
    </div>
  )
}
