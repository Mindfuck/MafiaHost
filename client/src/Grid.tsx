import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import { motion } from 'framer-motion'
import {
  BadgeX,
  HeartPulse,
  ScanEye,
  Ban,
  Search,
  Swords,
  LogOut,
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
  onAirRoles,
  nights,
  type Act,
  floorControl,
  hasFloor,
  isMob,
  marks,
  type Mark,
  type NightMark,
  type ReactionData,
  phases,
  roles,
  statuses,
  tieChoices,
  type View,
  type Role,
} from '../../shared/model'
import { MarkPicker, useSeatDrag } from './GameUI'
import { Camera, participant } from './media'

import { SymbolForRole, Reaction } from './Insignia'
type Toggle = (type: 'hidden' | 'muted' | 'interject', seat: number, value: boolean) => void

export function Art({ role, seat, theme }: { role?: Role; seat: number; theme: string }) {
  if (['deco', 'midnight'].includes(theme))
    return (
      <div className={'art crest ' + theme}>
        <div>{role ? <SymbolForRole role={role} /> : <Crown />}</div>
      </div>
    )
  const holiday = theme === 'newyear' || theme === 'halloween'
  const pack = holiday ? 'noir' : theme
  const n = (role ? Object.keys(roles).indexOf(role) : 7) * 2 + (seat % 2)
  // Frame tall portraits inside their own cell, away from seams and hands.
  const crop = pack === 'noir' && (role === 'don' || role === 'escort') ? 0.74 : 0.978
  return (
    <div
      className={'art' + (holiday ? ' portrait ' + theme : '')}
      style={{
        backgroundImage: 'url(/assets/themes/' + pack + '/roles.png)',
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
const nightIcons = {
  DOCTOR: [HeartPulse, 'Лікування'],
  ESCORT: [Ban, 'Блокування'],
  MAFIA: [Crosshair, 'Постріл'],
  DON: [Search, 'Дон'],
  SHERIFF: [ScanEye, 'Шериф'],
  MANIAC: [Swords, 'Напад'],
} as const

function Visits({ marks }: { marks: NightMark[] }) {
  if (!marks.length) return null
  const items = marks.map(({ night, phase, actors, result, state }) => {
    const [Icon, action] = nightIcons[phase as keyof typeof nightIcons]
    const label = result && result !== action ? action + ' · ' + result : action
    const status = state === 'proposal' ? 'Пропозиція' : state === 'choice' ? 'Вибір' : 'Затверджено'
    const title =
      'Ніч ' +
      night +
      ' · ' +
      status +
      ' · ' +
      phases[phase] +
      ' · №' +
      actors.join(', №') +
      ' · ' +
      label
    return { Icon, title, night, phase, label, state }
  })
  return (
    <div data-private className="visits" title={items.map((x) => x.title).join('\n')}>
      {items.map(({ Icon, title, night, phase, label, state }) => (
        <span key={title} data-action={phase} data-state={state} aria-label={title}>
          <Icon aria-hidden />
          {state === 'proposal' ? '?' : state === 'choice' ? '…' : night}
          <b>{label}</b>
        </span>
      ))}
    </div>
  )
}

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
  const cause =
    p.status === 'LEFT'
      ? LogOut
      : p.status === 'ELIMINATED_DISCONNECT'
        ? Cable
        : p.status === 'ELIMINATED_VOTE'
          ? Gavel
          : p.status === 'ELIMINATED_FOULS'
            ? BadgeX
            : p.status === 'ELIMINATED_NIGHT'
              ? Crosshair
              : Skull
  const Icon = cause
  const extra = v.interjection === p.seat
  const offer = (extra ? 'Завершити репліку' : 'Дати репліку') + ' · №' + p.seat
  const ballot = v.outcome?.ballot
  const choices = ballot === undefined ? v.votes : (v.ballots?.[ballot]?.votes ?? {})
  const votes = Object.values(choices).filter((x) => x === p.seat).length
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
    (director || (obs && night && v.settings.obsNight)) &&
    !host &&
    ((night && v.actors.includes(p.seat)) ||
      v.speaker === p.seat ||
      (v.phase === 'DUEL' && v.duel.includes(p.seat)))
  const options = director ? v.targetsByActor?.[who] : v.targets
  const voting = v.phase === 'VOTE'
  const tieBreak = director && tieChoices(v).includes(p.seat)
  const ballotNow = v.voteQueue?.[0] === p.seat
  const mode = voting ? v.settings.dayMode : v.settings.nightMode
  const accept = !director && v.pending[who] === p.seat
  const pick =
    (night || voting) &&
    !obs &&
    !host &&
    !out &&
    (director || accept || (mode === 'AUTO' && v.pending[who] === undefined)) &&
    options?.includes(p.seat)
  const pending =
    (night || voting) && (obs ? Object.values(v.pending).includes(p.seat) : v.pending[who] === p.seat)
  const selected =
    (night || (voting && !obs)) &&
    (v.inspection?.target === p.seat ||
      (obs &&
        Object.entries(v.actions).some(
          ([actor, n]) => n === p.seat && v.pending[+actor] === undefined,
        )) ||
      (v.actions[who] === p.seat && v.pending[who] === undefined))
  const nominate =
    (v.phase === 'DAY' || v.phase === 'SPEECH') &&
    !host &&
    !out &&
    (director || ((v.phase === 'DAY' || v.speaker === v.me) && canAnnotate(v))) &&
    p.seat !== (director ? v.speaker : v.me)
  const movable = director && !host && (v.phase === 'LOBBY' || v.draft?.includes(p.seat))
  const own = v.players.find((x) => x.seat === v.me)
  const visits = v.history.filter((x) => x.target === p.seat)
  const last = visits.find((x) => x.result === 'Мафія' || x.result === 'Шериф') ?? visits.at(-1)
  const team = v.user === 'play' && isMob(own?.role) && isMob(p.role) && p.seat !== v.me
  const reveal = obs && onAirRoles(v.phase, v.settings) && p.role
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
      layout={v.settings.effects && !out}
      transition={{ duration: 0.38 }}
      data-seat={p.seat}
      className={[
        'tile',
        drag,
        movable ? 'movable' : '',
        active ? 'active-turn' : '',
        pick || nominate || tieBreak ? 'can-pick' : '',
        v.nominated === p.seat ? 'proposed' : '',
        ballotNow ? 'ballot-now' : '',
        v.outcome?.selected === p.seat ? 'targeted' : '',
        v.speaker === p.seat && !host ? 'speaker' : '',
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
        if (tieBreak) act('tieBreak', { target: p.seat })
        else if (pick) act(accept ? 'accept' : 'pick', { seat: who, target: p.seat })
        else if (nominate) act('nominate', { target: p.seat })
        else edit()
      }}
    >
      {movable && (
        <Grip
          className="handle"
          aria-label={v.phase === 'DEAL' ? 'Перетягнути роль' : 'Перетягнути гравця'}
        />
      )}
      <div className="turn-info">
        {ballotNow && !pending && !selected && <span className="turn-tag">Голосування</span>}
        {(pending || selected || active) && (
          <span data-private className="turn-tag">
            {pending
              ? obs
                ? 'Пропозиція'
                : 'Підтвердити?'
              : selected
                ? 'Обрано'
                : v.meeting
                  ? 'Знайомство'
                  : 'Хід'}
          </span>
        )}
        <Visits marks={v.nightMarks.filter((x) => x.target === p.seat)} />
      </div>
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
          {p.immune && (
            <span className="shield" title="Імунітет від виключення до ночі">
              Імунітет
            </span>
          )}
          {!obs && !out && p.hidden && <VideoOff />}
          {!out && (!p.mic || !peer?.isMicrophoneEnabled) ? <MicOff /> : null}
          {!obs && !out && p.fouls > 0 && <span className="fouls">{'●'.repeat(p.fouls)}</span>}
          {!obs &&
            (votes > 0 ? (
              <span className="badge count" aria-label={'Отримано голосів · ' + votes}>
                {votes}
                <Vote />
              </span>
            ) : v.proposals?.includes(p.seat) ? (
              <span className="badge draft-badge">Вибір</span>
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
          {out && !p.role && last?.result === 'Мафія' && (
            <em data-private data-role="mafia">
              Мафія
            </em>
          )}
          {!!choices[p.seat] && <em className="cast-vote">→ №{choices[p.seat]}</em>}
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

      {bubble &&
        canReact(v.phase, p) &&
        !!bubble.privateTeam === night &&
        (!night || (v.user === 'play' && canReact(v.phase, own))) && (
          <div
            data-private={bubble.privateTeam}
            className={bubble.value.length > 3 || bubble.targets?.length ? 'bubble claim' : 'bubble'}
          >
            {!!bubble.targets?.length && <b>{bubble.targets.map((n) => '№' + n).join(' ')}</b>}
            <Reaction value={bubble.value} />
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
  // Trigger the animation on the current element exactly once. A focus
  // change may remount the tile while the original animation is running.
  const stage = useRef<HTMLDivElement>(null)
  const previous = useRef(v.players)
  useLayoutEffect(() => {
    const old = previous.current
    previous.current = v.players
    if (!v.settings.effects || v.phase === 'GAME_OVER' || v.phase === 'LOBBY') return
    for (const p of v.players) {
      if (alive(p) || !old.some((o) => o.seat === p.seat && alive(o))) continue
      const exit = stage.current?.querySelector('[data-seat="' + p.seat + '"] :is(.farewell, .on-air)')
      exit?.setAttribute('data-departing', '№' + p.seat + ' · ' + statuses[p.status])
    }
  }, [v.players, v.settings.effects, v.phase])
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
  // A quarter of the area, not a narrow full-height strip. Distribute
  // the other cameras over two half rows and two full rows.
  const large = focus.length === 1 && people.length >= 9
  const others = people.filter((p) => !focus.includes(p.seat))
  const upper = Math.round(others.length / 3)
  const lower = others.length - upper
  const rows = [Math.floor(upper / 2), Math.ceil(upper / 2), Math.floor(lower / 2), Math.ceil(lower / 2)]
  const spans = rows.flatMap((count, i) => Array(count).fill((i < 2 ? 30 : 60) / count))
  const [wideScreen, resize] = useState(
    () => matchMedia('(min-width: 901px) and (orientation: landscape)').matches,
  )
  useEffect(() => {
    const query = matchMedia('(min-width: 901px) and (orientation: landscape)')
    const update = () => resize(query.matches)
    query.addEventListener('change', update)
    return () => query.removeEventListener('change', update)
  }, [])
  const packed = large && (wideScreen || v.user === 'broadcast')
  return (
    <>
      {markAt > 0 && selected && canAnnotate(v) && (
        <MarkPicker v={v} seat={markAt} mark={notes[id]} save={markRole} close={() => openMark(0)} />
      )}
      <div
        ref={stage}
        {...gestures}
        className={
          'stage ' + (focus.length ? 'focus' : '') + (large ? ' large' : '') + (packed ? ' packed' : '')
        }
      >
        {packed ? (
          <div className="matrix">
            {tile(
              people.find((p) => p.seat === focus[0])!,
              30,
            )}
            {others.map((p, i) => tile(p, spans[i]))}
          </div>
        ) : (
          <>
            {focus.length > 0 && (
              <Matrix people={v.players.filter((p) => focus.includes(p.seat))} render={tile} />
            )}
            <Matrix people={others} render={tile} />
          </>
        )}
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
