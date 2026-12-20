import { useEffect, useRef, useState, type ReactNode } from 'react'
import { motion } from 'framer-motion'
import {
  BadgeX,
  Flag,
  Minus,
  Tag,
  Grip,
  Vote,
  Video,
  Mic,
  Cable,
  Crosshair,
  Gavel,
  MessageCircleMore,
  MicOff,
  Crown,
  VideoOff,
  Moon,
  Skull,
  Star,
  UserRound,
} from 'lucide-react'
import type { Room } from 'livekit-client'
import {
  alive,
  canAnnotate,
  canReact,
  nights,
  type Act,
  floorControl,
  hasFloor,
  isMob,
  marks,
  type Mark,
  type ReactionData,
  phases,
  roles,
  statuses,
  type View,
  type Role,
} from '../../shared/model'
import { MarkPicker, useSeatDrag } from './GameUI'
import { Camera, participant } from './media'

import { SymbolForRole, Reaction } from './Insignia'
type Toggle = (type: 'hidden' | 'muted' | 'interject', seat: number, value: boolean) => void

export function Art({ role, seat, theme }: { role?: Role; seat: number; theme: string }) {
  if (['deco', 'midnight', 'newyear', 'halloween'].includes(theme))
    return (
      <div className={'art crest ' + theme}>
        <div>{role ? <SymbolForRole role={role} /> : <Crown />}</div>
      </div>
    )
  const n = (role ? Object.keys(roles).indexOf(role) : 7) * 2 + (seat % 2)
  // Frame tall portraits inside their own cell, away from seams and hands.
  const crop = theme === 'noir' && (role === 'don' || role === 'escort') ? 0.74 : 0.978
  return (
    <div
      className="art"
      style={{
        backgroundImage: 'url(/assets/themes/' + theme + '/roles.png)',
        backgroundSize: 400 / crop + '% ' + 400 / crop + '%',
        backgroundPosition:
          (((n % 4) + (1 - crop) / 2) * 100) / (4 - crop) +
          '% ' +
          ((Math.floor(n / 4) + 0.01) * 100) / (4 - crop) +
          '%',
      }}
    />
  )
}
type Person = View['players'][number]
function Tile({
  v,
  p,
  room,
  bubble,
  mark,
  markRole,
  act,
  who,
  drag,
  toggle,
  edit,
  span,
}: {
  span: number
  v: View
  p: Person
  room?: Room
  toggle: Toggle
  bubble?: ReactionData
  mark?: Mark
  markRole: () => void
  act: Act
  who: number
  drag: string
  edit: () => void
}) {
  const peer = participant(room, p.mediaSeat ?? p.seat)
  const [stamp, show] = useState(false)
  const prev = useRef(p.status)
  const cause =
    p.status === 'ELIMINATED_DISCONNECT'
      ? Cable
      : p.status === 'ELIMINATED_VOTE'
        ? Gavel
        : p.status === 'ELIMINATED_FOULS'
          ? BadgeX
          : p.status === 'ELIMINATED_NIGHT'
            ? Crosshair
            : Skull
  const Icon = cause
  useEffect(() => {
    if (prev.current === p.status) return
    prev.current = p.status
    if (!v.settings.effects || alive(p)) {
      show(false)
      return
    }
    show(true)
    const t = setTimeout(() => show(false), 2000)
    return () => clearTimeout(t)
  }, [p.status])
  const extra = v.interjection === p.seat
  const offer = (extra ? 'Завершити репліку' : 'Дати репліку') + ' · №' + p.seat
  const votes = Object.values(v.votes).filter((x) => x === p.seat).length
  const obs = v.user === 'broadcast',
    host = p.seat === 0
  const out = !alive(p),
    live =
      out &&
      p.camera &&
      peer?.isCameraEnabled &&
      (v.phase === 'GAME_OVER' || (v.streamer === p.seat && (obs || v.me === p.seat)))
  const notes = canAnnotate(v) && !host && p.seat !== v.me && !out
  const director = v.user === 'host'
  const night = nights.includes(v.phase)
  const active =
    director &&
    !host &&
    ((night && v.actors.includes(p.seat)) ||
      v.speaker === p.seat ||
      (v.phase === 'DUEL' && v.duel.includes(p.seat)))
  const options = director ? v.targetsByActor?.[who] : v.targets
  const pick =
    night &&
    !host &&
    !out &&
    (director || (v.settings.nightMode === 'AUTO' && v.pending[who] === undefined)) &&
    options?.includes(p.seat)
  const pending = night && v.pending[who] === p.seat
  const selected =
    night &&
    (v.inspection?.target === p.seat || (v.actions[who] === p.seat && v.pending[who] === undefined))
  const nominate =
    v.phase === 'SPEECH' &&
    !host &&
    !out &&
    (director || (v.speaker === v.me && canAnnotate(v))) &&
    p.seat !== v.speaker &&
    !v.nominees.includes(p.seat)
  const movable = director && !host && (v.phase === 'LOBBY' || v.draft?.includes(p.seat))
  const own = v.players.find((x) => x.seat === v.me)
  const visits = v.history.filter((x) => x.target === p.seat)
  const last = visits.find((x) => x.result === 'Мафія' || x.result === 'Шериф') ?? visits.at(-1)
  const team = v.user === 'play' && isMob(own?.role) && isMob(p.role) && p.seat !== v.me
  const reveal = obs && v.settings.spoilers && p.role
  const frame = reveal
    ? 'identity ' + p.role
    : team
      ? 'mob'
      : last?.result === 'Мафія'
        ? 'mob'
        : last?.result === 'Шериф' || last?.result === 'Не мафія'
          ? 'clear'
          : last
            ? 'visited'
            : ''
  return (
    <motion.div
      style={{ gridColumn: 'span ' + span }}
      layout
      transition={{ duration: 0.38 }}
      data-seat={p.seat}
      className={[
        'tile',
        drag,
        movable ? 'movable' : '',
        active ? 'active-turn' : '',
        pick ? 'can-pick' : '',
        pending ? 'proposed' : selected ? 'targeted' : '',
        host ? 'presenter' : '',
        out && !live ? 'departed' : '',
        live ? 'streamer' : '',
        frame,
        p.mic && peer?.isSpeaking ? 'speaking' : '',
        v.user === 'host' && !host ? 'editable' : '',
      ].join(' ')}
      onContextMenu={(e) => {
        if (director && !host) {
          e.preventDefault()
          edit()
        }
      }}
      onClick={(e) => {
        if ((e.target as Element).closest('button')) return
        if (pick) act('pick', { seat: who, target: p.seat })
        else edit()
      }}
    >
      {movable && (
        <Grip
          className="handle"
          aria-label={v.phase === 'DEAL' ? 'Перетягнути роль' : 'Перетягнути гравця'}
        />
      )}
      {nominate && (
        <button
          className="nominate"
          aria-label={'Виставити №' + p.seat}
          title={'Виставити №' + p.seat}
          onClick={() => act('nominate', { target: p.seat })}
        >
          <Flag />
          <span>Виставити</span>
        </button>
      )}
      {(pending || selected || active) && (
        <span data-private className="turn-tag">
          {pending ? 'Підтвердити?' : selected ? 'Обрано' : 'Хід'}
        </span>
      )}
      {out && !live ? (
        <div className="farewell" data-cause={p.status}>
          <div className="seal">
            <Icon />
          </div>
          <strong>{statuses[p.status]}</strong>
        </div>
      ) : !p.visible ? (
        <Moon className="placeholder" />
      ) : (
        <>
          {!p.camera ? <VideoOff className="placeholder" /> : <UserRound className="placeholder" />}
          {p.camera && <Camera p={peer} frame={v.frames?.[p.mediaSeat ?? p.seat]} />}
        </>
      )}
      {own?.role && own.seat === p.seat && !out && !peer?.isCameraEnabled && v.phase !== 'DEAL' && (
        <div className="my-role" data-private>
          <Art seat={p.seat} role={own.role} theme={v.settings.theme} />
        </div>
      )}
      {live && (
        <strong className="on-air">
          {statuses[p.status]}
          {obs && p.seat === v.streamer ? ' · В ефірі' : ''}
        </strong>
      )}
      {v.user === 'host' && !host && alive(p) && !v.kicked?.includes(p.seat) && (
        <div className="quick-media">
          {floorControl(v.phase) && !v.openFloor && !p.muted && !hasFloor(v, p.seat) && (
            <button
              className="interject"
              title={offer}
              aria-label={offer}
              aria-pressed={extra}
              onClick={(e) => {
                e.stopPropagation()
                toggle('interject', p.seat, !extra)
              }}
            >
              <MessageCircleMore />
            </button>
          )}
          {(['muted', 'hidden'] as const).map((k) => {
            const name =
              (p[k] ? 'Дозволити ' : 'Вимкнути ') +
              (k === 'muted' ? 'мікрофон' : 'камеру') +
              ' за столом · №' +
              p.seat
            return (
              <button
                key={k}
                title={name}
                aria-label={name}
                aria-pressed={!!p[k]}
                className={p[k] ? 'off' : ''}
                onClick={(e) => {
                  e.stopPropagation()
                  toggle(k, p.seat, !p[k])
                }}
              >
                {k === 'muted' ? p.muted ? <MicOff /> : <Mic /> : p.hidden ? <VideoOff /> : <Video />}
              </button>
            )
          })}
        </div>
      )}
      <>
        <div className="topline">
          <span>
            {p.seat ? (
              '№' + p.seat
            ) : (
              <>
                <Crown /> Ведучий
              </>
            )}
          </span>
          {!obs && p.hidden && <VideoOff />}
          {!p.mic || !peer?.isMicrophoneEnabled ? <MicOff /> : null}
          {!obs && p.fouls > 0 && <span className="fouls">{'●'.repeat(p.fouls)}</span>}
          {!obs &&
            (votes > 0 ? (
              <span className="badge count" aria-label={'Отримано голосів · ' + votes}>
                {votes}
                <Vote />
              </span>
            ) : (
              v.nominees.includes(p.seat) && <span className="badge">Підозрюваний</span>
            ))}
        </div>
        <div className="caption">
          {p.seat > 0 && (
            <b data-private title={p.name}>
              {p.name}
            </b>
          )}
          {v.phase === 'VOTE' && !!v.votes[p.seat] && (
            <em className="cast-vote">→ №{v.votes[p.seat]}</em>
          )}
          {p.role && (!obs || reveal) && (
            <em data-private data-role={p.role}>
              {reveal && <Art role={p.role} seat={p.seat} theme={v.settings.theme} />}
              {roles[p.role]}
            </em>
          )}
          {notes && (
            <button
              className="my-mark"
              data-private
              data-role={mark}
              aria-label={'Мітка №' + p.seat}
              title={mark ? marks[mark] : 'Позначити гравця'}
              onClick={markRole}
            >
              {mark ? <SymbolForRole role={mark} /> : <Tag />}
              <span>{mark ? marks[mark] : 'Мітка'}</span>
            </button>
          )}
        </div>
      </>
      {!obs && alive(p) && !p.online && <div className="offline">Перепідключення…</div>}
      {last && (
        <div
          data-private
          className="visits"
          title={visits.map((x) => 'Ніч ' + x.night + ' · ' + x.result).join(' · ')}
        >
          {visits.map((x) => (
            <span key={x.phase + x.night}>
              {x.night} · {x.result}
            </span>
          ))}
        </div>
      )}
      {bubble && canReact(v.phase, p) && (
        <div className={bubble.value.length > 3 || bubble.targets?.length ? 'bubble claim' : 'bubble'}>
          {!!bubble.targets?.length && <b>{bubble.targets.map((n) => '№' + n).join(' ')}</b>}
          <Reaction value={bubble.value} />
        </div>
      )}
      {stamp && (
        <div className={'stamp ' + p.status + ' variant' + (p.seat % 2)}>
          <Icon />
          {!obs && statuses[p.status]}
        </div>
      )}
    </motion.div>
  )
}
type Slot = Person | { seat: number; empty: true }
function Matrix({ people, render }: { people: Slot[]; render: (p: Slot, span: number) => ReactNode }) {
  const ref = useRef<HTMLDivElement>(null),
    [rowCount, setRows] = useState(1),
    n = people.length
  useEffect(() => {
    if (!n) return
    const ob = new ResizeObserver(([entry]) => {
      const { width, height } = entry.contentRect
      if (!width || !height) return
      let best = Infinity,
        choice = 1
      for (let rows = 1; rows <= n; rows++) {
        const avg = n / rows
        const ratio = width / avg / (height / rows)
        const uneven = Math.log(Math.ceil(avg) / Math.floor(avg))
        const score = Math.abs(Math.log(ratio / 1.5)) + uneven * 0.65
        if (score < best) {
          best = score
          choice = rows
        }
      }
      setRows(choice)
    })
    ob.observe(ref.current!)
    return () => ob.disconnect()
  }, [n])
  // Distribute extra seats one per row, so 4 becomes 2+2 and 7 becomes
  // 4+3 or 3+2+2. Use a common grid to keep stable keys during resize.
  const rows = Math.max(1, Math.min(rowCount, n))
  const wide = Math.max(1, Math.ceil(n / rows)),
    narrow = Math.max(1, Math.floor(n / rows))
  const full = (n % rows) * wide
  return (
    <div
      ref={ref}
      className="matrix"
      style={{
        gridTemplateColumns: 'repeat(' + wide * narrow + ',minmax(0,1fr))',
        gridTemplateRows: 'repeat(' + rows + ',minmax(0,1fr))',
      }}
    >
      {people.map((p, i) => render(p, i < full ? narrow : wide))}
    </div>
  )
}
export function Grid({
  v,
  room,
  bubbles,
  toggle,
  act,
  who,
  choose,
}: {
  v: View
  room?: Room
  bubbles: Record<number, ReactionData>
  toggle: Toggle
  act: Act
  who: number
  choose: (seat: number) => void
}) {
  const { hover, gestures } = useSeatDrag(v, act)
  const [markAt, openMark] = useState(0)
  const selected = v.players.find((p) => p.seat === markAt && alive(p))
  const id = selected?.mediaSeat ?? markAt
  useEffect(() => {
    openMark(0)
  }, [v.phase, canAnnotate(v)])
  const k = 'role-notes-' + v.id + '-' + (v.players.find((p) => p.seat === v.me)?.mediaSeat ?? v.me)
  const [notes, update] = useState<Record<number, Mark | undefined>>(() =>
    (() => {
      try {
        return JSON.parse(localStorage.getItem(k) || '{}')
      } catch {
        return {}
      }
    })(),
  )
  const focus =
    v.phase === 'DEFENSE' || v.phase === 'SPEECH'
      ? [v.speaker]
      : v.phase === 'DUEL'
        ? v.duel.slice(0, 3)
        : []
  const markRole = (r: Mark) => {
    const obj = { ...notes, [id]: notes[id] === r ? undefined : r }
    update(obj)
    try {
      localStorage.setItem(k, JSON.stringify(obj))
    } catch {
      /* keep private marks in memory */
    }
  }
  function tile(p: Slot, span: number) {
    const drag = hover?.from === p.seat ? 'drag-source' : hover?.to === p.seat ? 'drag-over' : ''
    if ('empty' in p)
      return (
        <div
          key={'empty' + p.seat}
          data-seat={p.seat}
          className={'tile vacant ' + drag}
          style={{ gridColumn: 'span ' + span }}
        >
          <span>№{p.seat}</span>
          <small>Вільне місце</small>
          {v.user === 'host' && v.settings.seats > 4 && (
            <button
              title={'Прибрати місце №' + p.seat}
              onClick={() => act('removeSeat', { seat: p.seat })}
            >
              <Minus />
            </button>
          )}
        </div>
      )
    const edit = () => {
      if (v.user === 'host' && p.seat) choose(p.seat)
    }
    return (
      <Tile
        key={p.seat}
        {...{ v, p, room, edit, span, toggle, act, who, drag }}
        bubble={bubbles[p.seat]}
        mark={notes[p.mediaSeat ?? p.seat]}
        markRole={() => openMark(p.seat)}
      />
    )
  }
  const people: Slot[] =
    v.phase === 'LOBBY'
      ? [
          ...Array.from(
            { length: v.settings.seats },
            (_, i) => v.players.find((p) => p.seat === i + 1) ?? { seat: i + 1, empty: true as const },
          ),
          v.players.find((p) => !p.seat)!,
        ]
      : v.players
  return (
    <>
      {markAt > 0 && selected && canAnnotate(v) && (
        <MarkPicker v={v} seat={markAt} mark={notes[id]} save={markRole} close={() => openMark(0)} />
      )}
      <div {...gestures} className={'stage ' + (focus.length ? 'focus' : '')}>
        {focus.length > 0 && (
          <Matrix people={v.players.filter((p) => focus.includes(p.seat))} render={tile} />
        )}
        <Matrix people={people.filter((p) => !focus.includes(p.seat))} render={tile} />
      </div>
    </>
  )
}
export function Summary({ v, award }: { v: View; award: (seat: number) => void }) {
  return (
    <section className="summary">
      <h1>{v.winner}</h1>
      <div>
        {v.players
          .filter((p) => p.seat)
          .map((p) => (
            <div key={p.seat} className="row">
              <Art seat={p.seat} role={p.role} theme={v.settings.theme} />
              <b>
                №{p.seat} <span data-private>{p.name}</span>
              </b>
              <small data-private>{p.role && roles[p.role]}</small>
              {v.mvp === p.seat ? (
                <strong>★ MVP</strong>
              ) : (
                v.user === 'host' && (
                  <button title="Призначити MVP" onClick={() => award(p.seat)}>
                    <Star />
                  </button>
                )
              )}
            </div>
          ))}
      </div>
      <ol>
        {v.log
          .filter((l) => l.text !== phases[l.phase])
          .map((l, i) => (
            <li key={i} data-private>
              {l.day} · {l.text}
            </li>
          ))}
      </ol>
    </section>
  )
}
