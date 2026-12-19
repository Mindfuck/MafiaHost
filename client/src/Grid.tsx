import { useEffect, useRef, useState, type ReactNode } from 'react'
import { motion } from 'framer-motion'
import {
  BadgeX,
  Heart,
  Stethoscope,
  Axe,
  ThumbsUp,
  Search,
  Hand,
  Meh,
  Cable,
  Crosshair,
  Gavel,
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
  isMob,
  claims,
  reactions,
  phases,
  roles,
  statuses,
  type View,
  type Role,
} from '../../shared/model'
import { Camera, participant } from './media'

const icons = {
  civil: UserRound,
  mafia: Crosshair,
  don: Crown,
  sheriff: Star,
  doctor: Stethoscope,
  maniac: Axe,
  escort: Heart,
}
function SymbolForRole({ role }: { role: Role }) {
  const Icon = icons[role]
  return <Icon className={'role-icon ' + role} aria-hidden="true" />
}
export function Reaction({ value }: { value: string }) {
  const role = (Object.keys(roles) as Role[])[claims.indexOf(value)]
  const Icon = [ThumbsUp, Meh, Search, Hand][reactions.indexOf(value)]
  if (role)
    return (
      <>
        <SymbolForRole role={role} />
        {roles[role]}
      </>
    )
  return Icon ? <Icon aria-label={value} /> : null
}

export function Art({ role, seat, theme }: { role?: Role; seat: number; theme: string }) {
  const n = (role ? Object.keys(roles).indexOf(role) : 7) * 2 + (seat % 2)
  return (
    <div
      className="art"
      style={{
        backgroundImage: 'url(/assets/themes/' + theme + '/roles.png)',
        backgroundPosition: ((n % 4) * 100) / 3 + '% ' + (Math.floor(n / 4) * 100) / 3 + '%',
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
  edit,
  span,
}: {
  span: number
  v: View
  p: Person
  room?: Room
  bubble?: string
  mark?: Role
  markRole: (r: Role) => void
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
  const votes = Object.values(v.votes).filter((x) => x === p.seat).length
  const obs = v.user === 'broadcast',
    host = p.seat === 0
  const out = !alive(p),
    live =
      out && v.streamer === p.seat && p.status !== 'ELIMINATED_DISCONNECT' && (obs || v.me === p.seat)
  const notes = v.user === 'play' && !host && p.seat !== v.me && !out && v.phase !== 'DEAL'
  const own = v.players.find((x) => x.seat === v.me)
  const visits = v.history.filter((x) => x.target === p.seat)
  const last = visits.at(-1)
  const team = v.user === 'play' && isMob(own?.role) && isMob(p.role) && p.seat !== v.me
  const frame = team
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
        host ? 'presenter' : '',
        out && !live ? 'departed' : '',
        live ? 'streamer' : '',
        frame,
        p.mic && peer?.isSpeaking ? 'speaking' : '',
        v.user === 'host' && !host ? 'editable' : '',
      ].join(' ')}
      onClick={edit}
    >
      {out && !live ? (
        <div className="farewell">
          <div className="seal">
            <Icon />
          </div>
          {!obs && <strong>{statuses[p.status]}</strong>}
        </div>
      ) : !p.visible ? (
        <Moon className="placeholder" />
      ) : (
        <>
          {!p.camera ? <VideoOff className="placeholder" /> : <UserRound className="placeholder" />}
          {p.camera && <Camera p={peer} />}
        </>
      )}
      {own?.role && own.seat === p.seat && !out && !peer?.isCameraEnabled && v.phase !== 'DEAL' && (
        <div className="my-role" data-private>
          <Art seat={p.seat} role={own.role} theme={v.settings.theme} />
        </div>
      )}
      {live && <strong className="on-air">{statuses[p.status]} · В ефірі</strong>}
      {(!obs || v.settings.spoilers) && (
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
            {p.hidden && <VideoOff />}
            {!p.mic || !peer?.isMicrophoneEnabled ? <MicOff /> : null}
            {!obs && p.fouls > 0 && <span className="fouls">{'●'.repeat(p.fouls)}</span>}
            {!obs &&
              (votes > 0 ? (
                <span className="badge">{votes} 🗳</span>
              ) : (
                v.nominees.includes(p.seat) && <span className="badge">Кандидат</span>
              ))}
          </div>
          <div className="caption">
            {p.seat > 0 && <b data-private>{p.name}</b>}
            {p.role && <em data-private>{roles[p.role]}</em>}
          </div>
        </>
      )}
      {!obs && alive(p) && !p.online && <div className="offline">Перепідключення…</div>}
      {notes && (
        <div className="note-strip" data-private>
          {(Object.keys(roles) as Role[])
            .filter((r) => r === 'civil' || v.settings.roles[r] > 0)
            .map((r) => (
              <button
                key={r}
                type="button"
                title={'Моя позначка · ' + roles[r]}
                aria-label={'Позначити №' + p.seat + ' · ' + roles[r]}
                aria-pressed={mark === r}
                onClick={() => markRole(r)}
              >
                <SymbolForRole role={r} />
              </button>
            ))}
        </div>
      )}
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
      {!obs && bubble && (
        <div className={bubble.length > 5 ? 'bubble claim' : 'bubble'}>
          <Reaction value={bubble} />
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
function Matrix({
  people,
  render,
}: {
  people: Person[]
  render: (p: Person, span: number) => ReactNode
}) {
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
  choose,
}: {
  v: View
  room?: Room
  bubbles: Record<number, string>
  choose: (seat: number) => void
}) {
  const k = 'role-notes-' + v.id + '-' + (v.players.find((p) => p.seat === v.me)?.mediaSeat ?? v.me)
  const [notes, update] = useState<Record<number, Role | undefined>>(() =>
    JSON.parse(localStorage.getItem(k) || '{}'),
  )
  const focus =
    v.phase === 'DEFENSE' || v.phase === 'SPEECH'
      ? [v.speaker]
      : v.phase === 'DUEL'
        ? v.duel.slice(0, 3)
        : []
  function tile(p: Person, span: number) {
    const edit = () => {
      if (v.user === 'host' && p.seat) choose(p.seat)
    }
    const id = p.mediaSeat ?? p.seat
    const markRole = (r: Role) => {
      const obj = { ...notes, [id]: notes[id] === r ? undefined : r }
      update(obj)
      localStorage.setItem(k, JSON.stringify(obj))
    }
    return (
      <Tile
        key={p.seat}
        {...{ v, p, room, edit, span }}
        bubble={bubbles[p.seat]}
        mark={notes[id]}
        markRole={markRole}
      />
    )
  }
  return (
    <div className={'stage ' + (focus.length ? 'focus' : '')}>
      {focus.length > 0 && (
        <Matrix people={v.players.filter((p) => focus.includes(p.seat))} render={tile} />
      )}
      <Matrix people={v.players.filter((p) => !focus.includes(p.seat))} render={tile} />
    </div>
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
