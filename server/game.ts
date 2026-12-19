import { randomInt } from 'node:crypto'
import {
  alive,
  canSee,
  isMob,
  nights,
  phases,
  roles,
  statuses,
  talking,
  type Action,
  type Game,
  type Phase,
  type Player,
  type Role,
  type Settings,
  type Status,
  type User,
  type View,
} from '../shared/model'

export function check(condition: unknown, msg = 'Ця дія зараз недоступна'): asserts condition {
  if (!condition) throw Error(msg)
}
export function lobby(s: Settings): Game {
  return {
    players: [],
    phase: 'LOBBY',
    day: 1,
    speaker: 0,
    nominees: [],
    duel: [],
    votes: {},
    night: {},
    pending: {},
    intel: {},
    timer: { seconds: s.speech, end: 0 },
    log: [],
  }
}
function record(g: Game, text: string) {
  g.log.push({ text, day: g.day, phase: g.phase })
}
function enter(g: Game, s: Settings, phase: Phase) {
  g.phase = phase
  g.pending = {}
  g.timer = { seconds: s.speech, end: 0 }
  g.speaker = phase === 'SPEECH' ? g.players.find(alive)?.seat || 0 : 0
  if (phase === 'VOTE') g.votes = {}
  if (phase === 'DAY') {
    g.duel = []
    g.votes = {}
    g.nominees = []
  }
  if (phase !== 'GAME_OVER') delete g.winner
  record(g, phases[phase])
}
function player(g: Game, seat?: number) {
  const p = g.players.find((x) => x.seat === seat)
  check(p, 'Місце порожнє')
  return p
}
function deal(g: Game, s: Settings) {
  const n = g.players.length
  check(n >= 4, 'Потрібно щонайменше 4 гравці')
  const deck: Role[] = []
  for (const [role, count] of Object.entries(s.roles))
    for (let i = 0; i < count; i++) deck.push(role as Role)
  check(deck.length <= n, 'Більше ролей, ніж гравців. Запросіть ще гостей.')
  check(deck.filter(isMob).length * 2 < n, 'Для цього складу мафії потрібно більше гравців')
  while (deck.length < n) deck.push('civil')
  for (const p of g.players) p.role = deck.splice(randomInt(deck.length), 1)[0]
  enter(g, s, 'DEAL')
}
export function actors(g: Game, phase = g.phase) {
  return g.players
    .filter(
      (p) =>
        alive(p) &&
        (phase === 'VOTE' ||
          (phase === 'MAFIA' && isMob(p.role)) ||
          (nights.includes(phase) && p.role?.toUpperCase() === phase)),
    )
    .map((p) => p.seat)
}
function targets(g: Game, s: Settings, seat: number) {
  return g.players
    .filter(alive)
    .filter((p) => {
      if (g.phase === 'VOTE') return !g.nominees.length || g.nominees.includes(p.seat)
      if (g.phase === 'MAFIA') return !isMob(p.role)
      if (g.phase === 'DOCTOR')
        return (s.selfHeal || p.seat !== seat) && (s.repeatHeal || p.seat !== g.lastHeal)
      return p.seat !== seat
    })
    .map((p) => p.seat)
}
export function winners(votes: Record<number, number>) {
  const tally = new Map<number, number>()
  for (const v of Object.values(votes)) tally.set(v, (tally.get(v) || 0) + 1)
  const max = Math.max(...tally.values())
  return Array.from(tally)
    .filter(([, n]) => n === max)
    .map(([v]) => v)
}
function finish(g: Game, s: Settings, winner?: string) {
  const live = g.players.filter(alive),
    mob = live.filter((p) => isMob(p.role)).length,
    maniac = live.some((p) => p.role === 'maniac')
  if (!winner) {
    if (!live.length) winner = 'Нічия'
    else if (maniac && live.length <= 2 && mob === 0) winner = 'Перемога маніяка'
    else if (!maniac && mob === 0) winner = 'Перемога міста'
    else if (!maniac && mob * 2 >= live.length) winner = 'Перемога мафії'
  }
  if (!winner) return false
  g.winner = winner
  enter(g, s, 'GAME_OVER')
  record(g, winner)
  return true
}
function eliminate(g: Game, seat: number, status: Status) {
  const p = player(g, seat)
  p.status = status
  record(g, '№' + p.seat + ' · ' + p.name + ' — ' + statuses[status])
  if (!alive(p)) {
    g.nominees = g.nominees.filter((n) => n !== seat)
    g.duel = g.duel.filter((n) => n !== seat)
    for (const map of [g.votes, g.pending, ...Object.values(g.night)])
      if (map) {
        for (const [a, t] of Object.entries(map)) if (+a === seat || t === seat) delete map[+a]
      }
  }
}
// Access revocation survives game undo. Keep dealt seats and their roles,
// but remove outstanding decisions and advance past a departed speaker.
export function exclude(g: Game, s: Settings, seat: number) {
  const p = player(g, seat)
  if (g.phase === 'LOBBY') {
    g.players = g.players.filter((x) => x.seat !== seat)
    return
  }
  if (alive(p)) {
    eliminate(g, seat, 'ELIMINATED_DISCONNECT')
    if (g.phase !== 'GAME_OVER' && finish(g, s)) return
  }
  if (g.phase === 'SPEECH' && g.speaker === seat) next(g, s)
}
function dawn(g: Game, s: Settings) {
  const blocked = Object.values(g.night.ESCORT || {})
  function valid(phase: Phase) {
    return Object.entries(g.night[phase] || {}).filter(
      ([a]) => !blocked.includes(+a) && actors(g, phase).includes(+a),
    )
  }
  for (const phase of ['SHERIFF', 'DON'] as const) {
    for (const [a, t] of valid(phase)) {
      const r = player(g, t).role
      const info =
        phase === 'DON' ? (r === 'sheriff' ? 'шериф' : 'не шериф') : isMob(r) ? 'мафія' : 'не мафія'
      ;(g.intel[+a] ??= []).push('Ніч ' + g.day + ' · №' + t + ' — ' + info)
    }
  }
  const kill = winners(Object.fromEntries(valid('MAFIA')))
  const heal = valid('DOCTOR')[0]?.[1]
  g.lastHeal = heal
  const victims = new Set([...(kill.length === 1 ? kill : []), ...valid('MANIAC').map(([, t]) => t)])
  if (heal) victims.delete(heal)
  g.night = {}
  for (const t of victims) eliminate(g, t, 'ELIMINATED_NIGHT')
  if (!victims.size) record(g, 'Ніч минула без втрат')
  g.day++
  enter(g, s, 'DAWN')
  finish(g, s)
}
function startNight(g: Game, s: Settings) {
  g.night = {}
  g.duel = []
  g.nominees = []
  g.votes = {}
  enter(g, s, 'MAFIA')
}
function next(g: Game, s: Settings) {
  switch (g.phase) {
    case 'LOBBY':
      return deal(g, s)
    case 'DEAL':
      return startNight(g, s)
    case 'DAWN':
      return enter(g, s, 'DAY')
    case 'DAY':
      return enter(g, s, 'SPEECH')
    case 'SPEECH': {
      const n = g.players.find((p) => alive(p) && p.seat > g.speaker)
      if (!n) return enter(g, s, 'VOTE')
      g.speaker = n.seat
      g.timer = { seconds: s.speech, end: Date.now() + s.speech * 1000 }
      return
    }
    case 'DUEL':
      return enter(g, s, 'VOTE')
    case 'VOTE': {
      const best = winners(g.votes)
      if (best.length > 1 && !g.duel.length) {
        g.duel = best
        g.nominees = best
        return enter(g, s, 'DUEL')
      }
      if (best.length === 1) eliminate(g, best[0], 'ELIMINATED_VOTE')
      else record(g, 'Ніхто не вибув')
      if (!finish(g, s)) startNight(g, s)
      return
    }
    case 'GAME_OVER':
      return
    default: {
      if (g.phase === 'MAFIA' && s.peaceful && g.day === 1) {
        g.night = {}
        return enter(g, s, 'DAY')
      }
      const phase = nights.slice(nights.indexOf(g.phase) + 1).find((p) => actors(g, p).length)
      if (phase) enter(g, s, phase)
      else dawn(g, s)
    }
  }
}
function privateTurn(g: Game, s: Settings) {
  return nights.includes(g.phase) && !(s.peaceful && g.day === 1 && g.phase === 'MAFIA')
}
export function apply(g: Game, s: Settings, me: number, a: Action) {
  const host = me === 0,
    seat = host ? a.seat : me,
    val = a.value
  check(host || me > 0)
  if (a.type === 'nominate') {
    check((g.phase === 'DAY' || g.phase === 'SPEECH') && (host || talking(g, me)))
    check(a.target && alive(player(g, a.target)))
    if (!g.nominees.includes(a.target)) g.nominees.push(a.target)
    else if (host) g.nominees = g.nominees.filter((n) => n !== a.target)
    return
  }
  if (['pick', 'accept', 'cancel', 'clear'].includes(a.type)) {
    check(g.phase === 'VOTE' || privateTurn(g, s))
    check(seat && actors(g).includes(seat))
    const mode = g.phase === 'VOTE' ? s.dayMode : s.nightMode
    const votes = g.phase === 'VOTE' ? g.votes : (g.night[g.phase] ??= {})
    if (a.type === 'clear') {
      check(host)
      delete votes[seat]
      delete g.pending[seat]
      return
    }
    const target = a.type === 'pick' ? a.target : g.pending[seat]
    check(target && targets(g, s, seat).includes(target), 'Недоступна ціль')
    if (a.type !== 'pick') {
      check(!host && mode === 'HOST_ASSISTED')
      delete g.pending[seat]
      if (a.type === 'cancel') return
    } else {
      check(host || mode === 'AUTO')
      if (host && mode === 'HOST_ASSISTED') {
        g.pending[seat] = target
        return
      }
    }
    votes[seat] = target
    return
  }
  check(host, 'Лише для ведучого')
  switch (a.type) {
    case 'next':
      return next(g, s)
    case 'phase':
      check(
        typeof val === 'string' && Object.hasOwn(phases, val) && val !== 'LOBBY' && g.phase !== 'LOBBY',
      )
      if (val === 'GAME_OVER') finish(g, s, 'Гру завершено')
      else if (val === 'DAWN') dawn(g, s)
      else enter(g, s, val as Phase)
      break
    case 'speaker':
      check(g.phase === 'SPEECH' && seat && alive(player(g, seat)))
      g.speaker = seat
      break
    case 'winner':
      check(g.phase !== 'LOBBY' && typeof val === 'string' && val.length > 0)
      finish(g, s, val)
      break
    case 'mvp':
      check(g.phase === 'GAME_OVER')
      g.mvp = player(g, seat).seat
      break
    case 'fouls': {
      const p = player(g, seat)
      check(typeof val === 'number' && val >= 0 && val <= s.fouls)
      p.fouls = val
      record(g, 'Фоли №' + seat + ' · ' + val + '/' + s.fouls)
      if (val === s.fouls) {
        eliminate(g, p.seat, 'ELIMINATED_FOULS')
        if (g.phase !== 'LOBBY' && g.phase !== 'GAME_OVER') finish(g, s)
      }
      break
    }
    case 'status':
      check(seat && typeof val === 'string' && Object.hasOwn(statuses, val))
      eliminate(g, seat, val as Status)
      if (val === 'ALIVE' && player(g, seat).fouls === s.fouls) player(g, seat).fouls = s.fouls - 1
      break
    case 'role':
      check(g.phase !== 'LOBBY' && typeof val === 'string' && Object.hasOwn(roles, val))
      player(g, seat).role = val as Role
      break
    case 'timer': {
      const t = g.timer
      if (val === 'reset') g.timer = { seconds: s.speech, end: 0 }
      else if (val === 'add') {
        if (t.end > Date.now()) t.end += 15000
        else {
          t.seconds = t.end ? 15 : t.seconds + 15
          t.end = 0
        }
      } else if (t.end > Date.now()) {
        t.seconds = Math.ceil((t.end - Date.now()) / 1000)
        t.end = 0
      } else {
        if (t.end || !t.seconds) t.seconds = s.speech
        t.end = Date.now() + 1000 * t.seconds
      }
      break
    }
    case 'spoilers':
    case 'compat':
    case 'effects':
      s[a.type] = !s[a.type]
      break
    default:
      throw Error('Невідома команда')
  }
}
export function project(g: Game, s: Settings, user: User, me: number, online: number[]) {
  const host = user === 'host',
    finished = g.phase === 'GAME_OVER',
    all = host || finished || (user === 'broadcast' && s.spoilers)
  const mob = isMob(g.players.find((p) => p.seat === me)?.role)
  const vote = g.phase === 'VOTE',
    turn = vote || privateTurn(g, s)
  const active = turn ? actors(g) : []
  const actions = vote ? g.votes : g.night[g.phase] || {}
  const own = (map: Record<number, number>) => (map[me] ? { [me]: map[me] } : {})
  const roster = [{ name: 'Ведучий', seat: 0, status: 'ALIVE', fouls: 0 } as Player, ...g.players]
  return {
    phase: g.phase,
    day: g.day,
    speaker: g.speaker,
    nominees: g.nominees,
    duel: g.duel,
    timer: g.timer,
    log: g.log,
    mvp: g.mvp,
    winner: g.winner,
    me,
    user,
    settings: s,
    serverTime: Date.now(),
    intel: g.intel[me] || [],
    votes: g.votes,
    actors: all || vote ? active : active.filter((n) => n === me),
    targets: host || active.includes(me) ? targets(g, s, me) : [],
    actions: all || vote ? actions : own(actions),
    pending: host ? g.pending : own(g.pending),
    players: roster.map((p) => ({
      ...p,
      role:
        all || p.seat === me || (mob && isMob(p.role)) || (!alive(p) && s.reveal) ? p.role : undefined,
      online: online.includes(p.seat),
      visible: canSee(g, me, p.seat),
      mic: talking(g, p.seat) && canSee(g, me, p.seat),
    })),
  } satisfies Omit<View, 'id' | 'codec' | 'undo' | 'redo'>
}
