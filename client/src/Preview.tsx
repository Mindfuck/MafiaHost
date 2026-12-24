import { tr } from './i18n'
import { useState } from 'react'
import {
  Moon,
  Sun,
  RotateCcw,
  HeartPulse,
  Shield,
  Swords,
  Crosshair,
  ScanEye,
  ScanHeart,
  Heart,
  Gavel,
  Feather,
} from 'lucide-react'
import { isMob, preset, type Phase, type Role, type View } from '../../shared/model'
import { Grid } from './Grid'
import { Club, useLite } from './Noir'

const cast: [string, Role?][] = [
  ['Віра', 'mafia'],
  ['Лев', 'doctor'],
  ['Адель', 'don'],
  ['Софія', 'escort'],
  ['Максим', 'maniac'],
  ['Мирон', 'civil'],
  ['Олеся', 'sheriff'],
  ['Ведучий'],
]
const scenes = [
  ['Постріл', 'MAFIA', Crosshair, 1],
  ['Лезо', 'MANIAC', Swords, 5],
  ['Лікування', 'DOCTOR', HeartPulse, 2],
  ['Порятунок', 'DOCTOR', Shield, 2, 'MAFIA'],
  ['Пошук маніяка', 'DOCTOR_CHECK', ScanHeart, 2],
  ['Чари', 'ESCORT', Heart, 4],
  ['Шериф', 'SHERIFF', ScanEye, 7],
  ['Дон', 'DON', ScanEye, 3],
  ['Вигнання', 'EXCLUSION', Gavel, 0],
] as const

// A standalone, synthetic table. No permission requests, sockets, or real room data.
export default function Preview() {
  const [night, darken] = useState(true)
  const [seat, choose] = useState(6)
  const [cue, run] = useState<{ index: number; target: number; at: number }>()
  const graphics = useLite()
  const scene = cue && scenes[cue.index]
  const phase: Phase = scene?.[1] ?? 'DAY'
  const now = cue?.at ?? 0
  const exile = phase === 'EXCLUSION'
  const target = cue?.target ?? 0
  const actors = scene ? [scene[3]] : []
  const role = cast[target - 1]?.[1]
  const result =
    phase === 'DOCTOR_CHECK'
      ? role === 'maniac'
        ? 'Маніяк'
        : 'Не маніяк'
      : phase === 'DON'
        ? role === 'sheriff'
          ? 'Шериф'
          : 'Не шериф'
        : phase === 'SHERIFF'
          ? isMob(role)
            ? 'Мафія'
            : 'Не мафія'
          : undefined
  const v: View = {
    id: 'preview',
    me: -1,
    user: 'broadcast',
    day: 2,
    phase: result ? 'CHECK' : phase,
    settings: { ...preset(), obsNight: true, spoilers: true, theme: 'club' },
    codec: 'h264',
    players: cast.map(([name, role], i) => ({
      seat: role ? i + 1 : 0,
      name: tr(name),
      role,
      status: exile && i + 1 === target ? 'ELIMINATED_VOTE' : 'ALIVE',
      fouls: 0,
      online: true,
      visible: true,
      mic: true,
      camera: false,
    })),
    actors: exile ? [] : actors,
    actions: {},
    history: [],
    undo: false,
    redo: false,
    speaker: 0,
    nominees: [],
    duel: [],
    votes: {},
    log: [],
    pending: {},
    intel: [],
    blockedActors: [],
    targets: [],
    serverTime: now,
    timer: { seconds: 0, end: 0 },
    inspection: result ? { actor: actors[0], night: 2, target, phase, result } : undefined,
    confirmed: cue && !exile ? { target, at: now, phase, actors } : undefined,
    nightMarks:
      cue && !exile
        ? [
            { target, night: 2, phase, actors, state: 'confirmed', result },
            ...(scene?.[4] === 'MAFIA'
              ? [{ target, night: 2, phase: 'MAFIA' as const, actors: [1], state: 'confirmed' as const }]
              : []),
          ]
        : [],
  }
  return (
    <div
      className="table audition"
      data-theme="club"
      data-lite={graphics.simplified || undefined}
      data-club-night={night || undefined}
    >
      <Club />
      <header className="bar row between">
        <div className="brand">
          <img src="/assets/club/signet.svg" alt="" />
          {tr('Мафія')}
        </div>
        <div className="phase">
          <b>{tr('Нуар')}</b>
          <strong>{tr(scene?.[0] ?? 'Перегляд ефектів')}</strong>
        </div>
        <div className="row">
          <button
            onClick={() => darken(!night)}
            title={night ? tr('Увімкнути день') : tr('Увімкнути ніч')}
          >
            {night ? <Sun /> : <Moon />}
          </button>
          <button
            onClick={() => graphics.change(!graphics.simplified)}
            disabled={!!graphics.prefers}
            aria-pressed={graphics.simplified}
            title={tr('Спрощена графіка')}
          >
            <Feather />
          </button>
          <button
            onClick={() => {
              run(undefined)
              choose(6)
            }}
            title={tr('Скинути')}
          >
            <RotateCcw />
          </button>
        </div>
      </header>
      <div
        className="audition-stage"
        onClick={(e) => {
          const n = Number((e.target as Element).closest<HTMLElement>('[data-seat]')?.dataset.seat)
          if (n) {
            run(undefined)
            choose(n)
          }
        }}
      >
        <Grid
          v={v}
          lite={graphics.simplified}
          bubbles={{}}
          act={() => {}}
          toggle={() => {}}
          who={0}
          choose={() => {}}
        />
      </div>
      <div className="cue-controls">
        <label>
          {tr('Ціль')}{' '}
          <select
            value={seat}
            onChange={(e) => {
              run(undefined)
              choose(+e.target.value)
            }}
          >
            {cast.slice(0, -1).map(([name], i) => (
              <option key={i} value={i + 1}>
                №{i + 1} · {tr(name)}
              </option>
            ))}
          </select>
        </label>
        {scenes.map(([name, action, Icon], index) => (
          <button
            key={tr(name)}
            aria-pressed={cue?.index === index}
            onClick={() => {
              if (exile && action === 'EXCLUSION') {
                run(undefined)
                return
              }
              run({ index, target: seat, at: Date.now() })
            }}
          >
            <Icon />
            {tr(name)}
          </button>
        ))}
      </div>
      {graphics.simplified && <small>{tr('Спрощена графіка · анімації вимкнено')}</small>}
    </div>
  )
}
