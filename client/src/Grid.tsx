import { useEffect, useRef, useState, type ReactNode } from 'react'
import { motion, AnimatePresence } from 'framer-motion'
import { BadgeX, Cable, Crosshair, Gavel, MicOff, Moon, Skull, Star, UserRound } from 'lucide-react'
import type { Room } from 'livekit-client'
import { alive, phases, roles, statuses, type View, type Role } from '../../shared/model'
import { Camera, participant } from './media'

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
  edit,
  span,
}: {
  span: number
  v: View
  p: Person
  room?: Room
  bubble?: string
  mark: number
  edit: () => void
}) {
  const peer = participant(room, p.seat)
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
  const restricted = !p.visible,
    desat = !alive(p) && !stamp
  return (
    <motion.div
      style={{ gridColumn: 'span ' + span }}
      layout
      transition={{ duration: 0.38 }}
      data-seat={p.seat}
      className={
        'tile mark' + mark + (desat ? ' out' : '') + (p.visible && peer?.isSpeaking ? ' speaking' : '')
      }
      onClick={edit}
    >
      {restricted ? (
        <Moon className="placeholder" />
      ) : (
        <>
          <UserRound className="placeholder" />
          <Camera p={peer} />
        </>
      )}
      <div className="topline">
        <span>{p.seat ? '№' + p.seat : 'Ведучий'}</span>
        {!p.mic || !peer?.isMicrophoneEnabled ? <MicOff /> : null}
        {p.fouls > 0 && <span className="fouls">{'●'.repeat(p.fouls)}</span>}
        {votes > 0 ? (
          <span className="badge">{votes} 🗳</span>
        ) : (
          v.nominees.includes(p.seat) && <span className="badge">Кандидат</span>
        )}
      </div>
      <div className="caption">
        {!alive(p) && <Icon aria-label={statuses[p.status]} />}
        {p.seat > 0 && <b data-private>{p.name}</b>}
        {p.role && <em data-private>{roles[p.role]}</em>}
      </div>
      {!p.online && <div className="offline">{alive(p) ? 'Перепідключення…' : statuses[p.status]}</div>}
      {bubble && <div className="bubble">{bubble}</div>}
      {stamp && (
        <div className={'stamp ' + p.status + ' variant' + (p.seat % 2)}>
          <Icon />
          {statuses[p.status]}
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
function Vector({ v }: { v: View }) {
  const prev = useRef<Record<number, number>>({})
  const [line, set] = useState<number[]>()
  useEffect(() => {
    const changed = Object.keys(v.actions)
      .map(Number)
      .find((n) => prev.current[n] !== v.actions[n])
    prev.current = v.actions
    if (!changed || !['MAFIA', 'SHERIFF', 'DON'].includes(v.phase) || !v.settings.spoilers) return
    const a = document.querySelector('[data-seat="' + changed + '"]')?.getBoundingClientRect()
    const b = document.querySelector('[data-seat="' + v.actions[changed] + '"]')?.getBoundingClientRect()
    if (a && b) set([a.x + a.width / 2, a.y + a.height / 2, b.x + b.width / 2, b.y + b.height / 2])
  }, [v.actions])
  return line ? (
    <svg className="vector">
      <motion.line
        x1={line[0]}
        y1={line[1]}
        x2={line[2]}
        y2={line[3]}
        initial={{ pathLength: 0 }}
        animate={{ pathLength: 1, opacity: [1, 1, 0] }}
        transition={{ duration: 1 }}
        onAnimationComplete={() => set(undefined)}
        stroke="var(--accent)"
        strokeWidth={4}
      />
    </svg>
  ) : null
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
  const k = 'notes-' + v.id + '-' + v.me
  const [notes, update] = useState<Record<number, number>>(() =>
    JSON.parse(localStorage.getItem(k) || '{}'),
  )
  const focus = v.phase === 'SPEECH' ? [v.speaker] : v.phase === 'DUEL' ? v.duel.slice(0, 3) : []
  function tile(p: Person, span: number) {
    const edit = () => {
      if (v.user === 'play' && p.seat && p.seat !== v.me) {
        const obj = { ...notes, [p.seat]: ((notes[p.seat] || 0) + 1) % 4 }
        update(obj)
        localStorage.setItem(k, JSON.stringify(obj))
      } else if (v.user === 'host' && p.seat) choose(p.seat)
    }
    return (
      <Tile
        key={p.seat}
        {...{ v, p, room, edit, span }}
        bubble={bubbles[p.seat]}
        mark={v.user === 'play' ? notes[p.seat] || 0 : 0}
      />
    )
  }
  return (
    <div className={'stage ' + (focus.length ? 'focus' : '')}>
      {focus.length > 0 && (
        <Matrix people={v.players.filter((p) => focus.includes(p.seat))} render={tile} />
      )}
      <Matrix people={v.players.filter((p) => !focus.includes(p.seat))} render={tile} />
      {v.user === 'broadcast' && (
        <>
          <Vector v={v} />
          <AnimatePresence>
            <motion.h2
              className="lower"
              key={v.phase}
              initial={{ x: -140, opacity: 0 }}
              animate={{ x: 0, opacity: [1, 1, 1, 0] }}
              transition={{ duration: 3 }}
            >
              {phases[v.phase]}
            </motion.h2>
          </AnimatePresence>
        </>
      )}
    </div>
  )
}
export function Summary({ v, award }: { v: View; award: (seat: number) => void }) {
  return (
    <section className="summary">
      <h1>{v.winner}</h1>
      <div>
        {v.players.slice(1).map((p) => (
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
