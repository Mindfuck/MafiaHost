import { randomInt } from 'node:crypto'
import {
  alive,
  canWithdraw,
  nominationRequired,
  nominationTaken,
  dealDisplayMs,
  type Highlight,
  canSee,
  canBuzz,
  speakingOrder,
  studioPortraits,
  stepId,
  onAirRoles,
  phaseLabel,
  canSetImmunity,
  floorControl,
  hasFloor,
  cameraAllowed,
  isMob,
  inDiscussion,
  passLabel,
  nights,
  nightTurns,
  modes,
  phases,
  roles,
  statuses,
  talking,
  tieChoices,
  voteDuration,
  type Action,
  type Game,
  type NightStep,
  type NightMark,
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
function record(g: Game, text: string, highlight?: Highlight) {
  g.log.push({
    text,
    day: g.day,
    phase: g.phase,
    highlight,
    night: g.phase === 'WAKE' || nights.includes(g.phase) ? g.nightNumber : undefined,
  })
}
// Private entries travel through the same checkpoints as the game, never to other sockets.
function audit(g: Game, text: string) {
  g.log.push({
    day: g.day,
    phase: g.phase,
    night: nights.includes(g.phase) ? g.nightNumber : undefined,
    text,
    hostOnly: true,
  })
}
function speechDuration(phase: Phase, s: Settings) {
  return phase === 'DEFENSE' || phase === 'FAREWELL' ? 30 : s.speech
}
function setSpeaker(g: Game, s: Settings, seat: number) {
  delete g.interjection
  delete g.nominated
  delete g.reminder
  delete g.passed
  delete g.turnDone
  if (g.phase === 'SPEECH') {
    const pick = g.dayPicks?.find((x) => x.actor === seat)
    if (pick && !nominationTaken(g, pick.target)) g.nominated = pick.target
    g.dayPicks = g.dayPicks?.filter((x) => x.actor !== seat)
  }
  g.speaker = seat
  audit(g, phaseLabel(g))
  const seconds = speechDuration(g.phase, s)
  g.timer = { seconds, end: Date.now() + seconds * 1000 }
}
function enter(g: Game, s: Settings, phase: Phase) {
  if (!['DAWN', 'DAY', 'SPEECH', 'GAME_OVER'].includes(phase)) delete g.sunrise
  if (phase !== 'GAME_OVER') {
    delete g.obsStats
    delete g.obsFinale
  }
  if (phase === 'BUZZ') g.buzzAt = Date.now()
  else delete g.buzzAt
  delete g.interjection
  delete g.nominated
  delete g.reminder
  delete g.passed
  if (!nights.includes(phase)) g.meeting = false
  if (phase !== 'CHECK') delete g.inspection
  delete g.confirmed
  delete g.nightSteps
  delete g.turnDone
  // A farewell is part of the same ballot. Keep its details available, but
  // collapse the sheet so it never covers the speaker or the exit animation.
  if (phase === 'FAREWELL' || (phase === 'RESULTS' && g.phase === 'FAREWELL')) {
    g.resultsHidden = true
  } else {
    delete g.resultsHidden
    delete g.outcome
  }
  if (!['SPEECH', 'BEFORE_DEFENSE', 'DEFENSE'].includes(phase)) delete g.notice
  if (!['BUZZ', 'SPEECH'].includes(phase)) delete g.dayPicks
  delete g.voteQueue
  if (!g.meeting && phase !== 'DEAL' && phase !== 'NIGHT_START') delete g.dealt
  g.phase = phase
  g.pending = {}
  g.speaker = 0
  g.queue = phase === 'FAREWELL' ? (g.queue ?? []) : []
  g.timer = {
    seconds:
      nights.includes(phase) ||
      ['BEFORE_DEFENSE', 'DECIDE', 'RESULTS', 'EXCLUSION', 'WAKE'].includes(phase)
        ? 0
        : s.speech,
    end: 0,
  }
  if (phase === 'SPEECH' || phase === 'DEFENSE' || phase === 'FAREWELL') {
    if (phase === 'SPEECH') {
      g.queue = speakingOrder(g)
      g.first = g.queue[0]
    } else if (phase === 'DEFENSE') g.queue = g.nominees.filter((n) => alive(player(g, n)))
    check(g.queue.length)
    setSpeaker(g, s, g.queue[0])
  }
  if (phase === 'VOTE') {
    g.votes = {}
    if (s.sequential) g.voteQueue = [...g.nominees]
    const seconds = voteDuration(s)
    g.timer = { seconds, end: Date.now() + seconds * 1000 }
  }
  if (phase === 'BUZZ') g.timer = { seconds: 60, end: Date.now() + 60000 }
  if (phase === 'DAY' || phase === 'BUZZ' || phase === 'GAME_OVER') {
    delete g.nominated
    delete g.reminder
    delete g.passed
    g.duel = []
    g.votes = {}
    g.nominees = []
    delete g.nominatedBy
  }
  if (phase !== 'GAME_OVER') delete g.winner
  if (!g.speaker) record(g, g.meeting ? phaseLabel(g) : phases[phase])
}
function player(g: Game, seat?: number) {
  const p = g.players.find((x) => x.seat === seat)
  check(p, 'Місце порожнє')
  return p
}
function remaining(g: Game, s: Settings) {
  const deck: Role[] = []
  for (const [r, n] of Object.entries(s.roles)) for (let i = 0; i < n; i++) deck.push(r as Role)
  while (deck.length < g.players.length) deck.push('civil')
  for (const p of g.players)
    if (p.role) {
      const i = deck.indexOf(p.role)
      if (i >= 0) deck.splice(i, 1)
    }
  return deck
}
function assign(g: Game, p: Player, role: Role) {
  const choices = studioPortraits[role].filter(
    (i) => !g.players.some((other) => other !== p && other.portrait === i),
  )
  p.role = role
  // Overflow seats in a custom deck use the generic noir art.
  p.portrait = choices.length ? choices[randomInt(choices.length)] : -1
  audit(g, 'Роль №' + p.seat + ' · ' + roles[role] + (g.draft?.includes(p.seat) ? ' (чернетка)' : ''))
}
function clearRole(p: Player) {
  delete p.role
  delete p.portrait
}
function give(g: Game, s: Settings, p: Player, value?: Action['value']) {
  check(g.phase === 'DEAL' && !p.role, 'Це місце вже отримало роль')
  const deck = remaining(g, s)
  check(deck.length)
  const role = value === undefined ? deck[randomInt(deck.length)] : value
  check(deck.includes(role as Role), 'Такої карти більше немає')
  assign(g, p, role as Role)
}
function deal(g: Game, s: Settings, manual = false) {
  const n = g.players.length
  check(n >= 4, 'Потрібно щонайменше 4 гравці')
  check(
    Object.values(s.roles).reduce((sum, n) => sum + n, 0) <= n,
    'Більше ролей, ніж гравців. Запросіть ще гостей.',
  )
  check((s.roles.mafia + s.roles.don) * 2 < n, 'Для цього складу мафії потрібно більше гравців')
  for (const p of g.players) clearRole(p)
  enter(g, s, 'DEAL')
  if (!manual) autoDeal(g, s)
}
function autoDeal(g: Game, s: Settings) {
  g.draft = g.players.filter((p) => !p.role).map((p) => p.seat)
  for (const seat of g.draft) give(g, s, player(g, seat))
}
function blocked(g: Game, seat: number, phase: Phase) {
  return (
    !g.meeting &&
    phase !== 'ESCORT' &&
    nightTurns.includes(phase) &&
    Object.values(g.night.ESCORT ?? {}).includes(seat)
  )
}
// The escort removes the right to act, never the role's place in the night.
function phaseSeats(g: Game, phase = g.phase) {
  return g.players
    .filter(
      (p) =>
        alive(p) &&
        (phase === 'VOTE' ||
          (phase === 'MAFIA' && isMob(p.role)) ||
          // Keep the check after an elimination so the phase order cannot reveal the maniac.
          (phase === 'DOCTOR_CHECK' &&
            p.role === 'doctor' &&
            g.players.some((x) => x.role === 'maniac')) ||
          (nights.includes(phase) && p.role?.toUpperCase() === phase)),
    )
    .map((p) => p.seat)
}
export function actors(g: Game, phase = g.phase) {
  return phaseSeats(g, phase).filter((seat) => !blocked(g, seat, phase))
}
function isInspection(phase: Phase) {
  return phase === 'DON' || phase === 'SHERIFF' || phase === 'DOCTOR_CHECK'
}
function targets(g: Game, s: Settings, seat: number) {
  const previousBlock =
    g.phase === 'ESCORT'
      ? g.history?.[seat]?.find((x) => x.phase === 'ESCORT' && x.night === (g.nightNumber || g.day) - 1)
          ?.target
      : undefined
  const healedSelf =
    g.history?.[seat]?.filter(
      (x) => x.phase === 'DOCTOR' && x.target === seat && x.result === 'Лікування',
    ).length || 0
  const self = s.selfHeal && (!s.selfHealLimit || healedSelf < s.selfHealLimit)
  const inspect = isInspection(g.phase)
  const choices = g.players
    .filter((p) => alive(p) || (inspect && !!p.role))
    .filter((p) => {
      if (g.phase === 'VOTE') {
        if (!g.nominees.includes(p.seat)) return false
        if (!g.voteQueue) return true
        return g.voteQueue[0] === p.seat && g.votes[seat] === undefined
      }
      // A teammate must also be able to agree to being the target.
      if (g.phase === 'MAFIA') return true
      if (g.phase === 'DOCTOR') return (self || p.seat !== seat) && p.seat !== g.lastHeal
      return p.seat !== seat && p.seat !== previousBlock
    })
    .map((p) => p.seat)
  if (g.phase === 'MANIAC' || (g.phase === 'MAFIA' && s.allowPass)) choices.push(0)
  return choices
}
export function winners(votes: Record<number, number>) {
  const tally = new Map<number, number>()
  for (const v of Object.values(votes)) tally.set(v, (tally.get(v) || 0) + 1)
  const max = Math.max(...tally.values())
  return Array.from(tally)
    .filter(([, n]) => n === max)
    .map(([v]) => v)
}
function maniacWins(live: Player[]) {
  return live.length <= 2 && live.some((p) => p.role === 'maniac')
}
function winnerOf(g: Game) {
  const live = g.players.filter(alive),
    mob = live.filter((p) => isMob(p.role)).length,
    maniac = live.some((p) => p.role === 'maniac')
  if (!live.length) return 'Нічия'
  if (maniacWins(live)) return 'Перемога маніяка'
  if (!maniac && mob === 0) return 'Перемога міста'
  if (!maniac && mob * 2 >= live.length) return 'Перемога мафії'
}
function finish(g: Game, s: Settings, winner = winnerOf(g)) {
  if (!winner) return false
  g.winner = winner
  delete g.obsStats
  g.obsFinale = true
  enter(g, s, 'GAME_OVER')
  record(g, winner)
  return true
}
function eliminate(g: Game, seat: number, status: Status) {
  const p = player(g, seat)
  p.status = status
  record(g, '№' + p.seat + ' · ' + p.name + ' — ' + statuses[status], {
    kind: 'status',
    target: seat,
    status,
  })
  if (!alive(p)) {
    if (g.notice?.target === seat) delete g.notice
    if (g.nominated === seat) delete g.nominated
    if (g.dayPicks) g.dayPicks = g.dayPicks.filter((x) => x.actor !== seat && x.target !== seat)
    if (g.speaker === seat) delete g.nominated
    delete p.immune
    if (g.interjection === seat) delete g.interjection
    g.nominees = g.nominees.filter((n) => n !== seat)
    g.duel = g.duel.filter((n) => n !== seat)
    if (g.phase === 'VOTE' && g.voteQueue?.[0] === seat) g.timer.end = Date.now()
    for (const map of [g.votes, g.pending, ...Object.values(g.night)])
      if (map) {
        for (const [a, t] of Object.entries(map)) if (+a === seat || t === seat) delete map[+a]
      }
  }
}
// Access revocation survives game undo. Keep dealt seats and their roles,
// but remove outstanding decisions and advance past a departed speaker.
export function exclude(g: Game, s: Settings, seat: number, left = false) {
  const status = left ? 'LEFT' : 'ELIMINATED_DISCONNECT'
  const p = player(g, seat)
  if (g.streamer === seat) delete g.streamer
  // A guest leaving the post-game discussion cannot change the recorded result.
  if (g.phase === 'GAME_OVER') return
  if (g.phase === 'DEAL') {
    // The roster changed before confirmation. Do not resolve a winner
    // (or expose a private draft) using a partial deck.
    for (const guest of g.players) clearRole(guest)
    delete g.draft
    enter(g, s, 'LOBBY')
    record(g, 'Склад змінився. Роздайте ролі знову.')
  }
  if (g.phase === 'LOBBY') {
    if (g.restore) delete g.restore.assignments[p.mediaSeat ?? seat]
    g.players = g.players.filter((x) => x.seat !== seat)
    return
  }
  if (alive(p)) {
    eliminate(g, seat, status)
    if (!(g.phase === 'FAREWELL' || (g.phase === 'RESULTS' && g.queue?.length)) && finish(g, s)) return
  }
  if (p.status !== status) eliminate(g, seat, status)
  if (['SPEECH', 'DEFENSE', 'FAREWELL'].includes(g.phase) && g.speaker === seat) next(g, s)
}
function inspect(g: Game, phase: Phase, actor: number, target: number) {
  const role = player(g, target).role
  const result = Object.values(g.night.ESCORT || {}).includes(actor)
    ? 'Дію заблоковано'
    : phase === 'DOCTOR_CHECK'
      ? role === 'maniac'
        ? 'Маніяк'
        : 'Не маніяк'
      : phase === 'DON'
        ? role === 'sheriff'
          ? 'Шериф'
          : 'Не шериф'
        : isMob(role)
          ? 'Мафія'
          : 'Не мафія'
  const visit = { night: g.nightNumber || g.day, phase, target, result }
  const history = (g.history ??= {})
  ;(history[actor] ??= []).push(visit)
  ;(g.intel[actor] ??= []).push('Ніч ' + visit.night + ' · №' + target + ' — ' + result.toLowerCase())
  return { ...visit, actor }
}
function resolveNight(g: Game) {
  const blocked = Object.values(g.night.ESCORT || {})
  const history = (g.history ??= {})
  const victims = new Set<number>(),
    protectedSeats = new Set<number>()
  let lastHeal: number | undefined
  for (const phase of nightTurns) {
    for (const [seat, target] of Object.entries(g.night[phase] || {})) {
      const actor = +seat
      if (!actors(g, phase).includes(actor) || !target) continue
      if (isInspection(phase)) {
        // Older checkpoints may be past a check without its result yet.
        if (!history[actor]?.some((x) => x.night === (g.nightNumber || g.day) && x.phase === phase))
          inspect(g, phase, actor, target)
        continue
      }
      let result = ''
      if (phase !== 'ESCORT' && blocked.includes(actor)) result = 'Дію заблоковано'
      else if (phase === 'DOCTOR') {
        lastHeal = target
        protectedSeats.add(target)
        result = 'Лікування'
      } else if (phase === 'ESCORT') result = 'Заблоковано'
      else {
        victims.add(target)
        result = phase === 'MAFIA' ? 'Постріл' : 'Напад'
      }
      ;(history[actor] ??= []).push({ night: g.nightNumber || g.day, phase, target, result })
    }
  }
  g.lastHeal = lastHeal
  for (const t of protectedSeats) victims.delete(t)
  return victims
}
function dawn(g: Game, s: Settings) {
  const victims = resolveNight(g)
  g.sunrise = { at: Date.now(), victims: [...victims] }
  g.night = {}
  for (const t of victims) eliminate(g, t, 'ELIMINATED_NIGHT')
  if (!victims.size) record(g, 'Ніч минула без втрат', { kind: 'peace' })
  if (!g.intro) g.day++
  g.intro = false
  enter(g, s, 'DAWN')
  finish(g, s)
}
function startNight(g: Game, s: Settings) {
  if (g.phase === 'DEAL' && g.draft?.length) revealCards(g, g.draft)
  delete g.draft
  delete g.nominatedBy
  g.intro = g.phase === 'DEAL'
  g.meeting = false
  for (const p of g.players) delete p.immune
  g.nightNumber = (g.nightNumber || 0) + 1
  g.night = {}
  g.duel = []
  g.nominees = []
  g.votes = {}
  enter(g, s, 'NIGHT_START')
}
// Introductions are independent of the action order. The Don also joins the group.
const meetingOrder: Phase[] = ['ESCORT', 'DON', 'MAFIA', 'SHERIFF', 'DOCTOR', 'MANIAC']
function firstTurn(g: Game, introduction = g.meeting) {
  return (
    (introduction ? meetingOrder : nightTurns).find((phase) => phaseSeats(g, phase).length) ?? 'WAKE'
  )
}
function meeting(g: Game, s: Settings) {
  // A saved peaceful first night from before introductions is at the mafia meeting.
  return g.meeting ?? (!!g.intro && s.peaceful && g.phase === 'MAFIA')
}
function privateTurn(g: Game, s: Settings) {
  return nightTurns.includes(g.phase) && !meeting(g, s)
}
function following(g: Game) {
  const phase = g.inspection?.phase ?? g.phase
  // In an older saved night, the mafia may already have acted before the escort.
  if (g.meeting === undefined && phase === 'MAFIA' && actors(g, 'ESCORT').length && !g.night.ESCORT)
    return 'ESCORT'
  // A lone Don has already met the host. Keep the collective turn on action nights.
  const order = g.meeting ? meetingOrder : nightTurns
  return order
    .slice(order.indexOf(phase) + 1)
    .find(
      (p) =>
        phaseSeats(g, p).length &&
        !(g.meeting && p === 'MAFIA' && !g.players.some((x) => alive(x) && x.role === 'mafia')) &&
        !(phase === 'ESCORT' && p === 'MAFIA' && g.night.MAFIA),
    )
}
function nextIssue(g: Game, s: Settings) {
  const eligible = tieChoices(g)
  if (eligible.length && !eligible.includes(g.outcome?.selected ?? 0))
    return 'Оберіть одного з лідерів переголосування для виключення'
  if (g.phase === 'DEAL' && g.players.some((p) => !p.role)) return 'Спершу роздайте всі карти'
  if (g.turnDone) return
  if ((g.phase === 'DAY' || g.phase === 'BUZZ') && !g.players.some(alive))
    return 'Поверніть гравця до гри або оголосіть результат'
  if (nominationRequired(g, s) && !g.nominated) return 'Перший промовець має виставити іншого гравця'
  if (!privateTurn(g, s)) return
  const moves = g.night[g.phase] || {}
  const needed = actors(g).filter((n) => targets(g, s, n).length)
  if (needed.some((n) => g.pending[n] !== undefined || !targets(g, s, n).includes(moves[n])))
    return 'Очікуємо на вибір усіх учасників ходу'
  if (g.phase === 'MAFIA' && new Set(needed.map((n) => moves[n])).size > 1)
    return 'Мафія й Дон мають обрати однакову дію'
}
function toBallot(g: Game, s: Settings) {
  if (!g.nominees.length) return startNight(g, s)
  enter(g, s, g.nominees.length === 1 ? 'EXCLUSION' : 'DECIDE')
}
function verdict(g: Game, s: Settings, seat?: number, ballot?: number) {
  let message = 'За повторної рівності голосів ніхто не вибуває'
  const suspect = seat ? player(g, seat) : undefined
  if (suspect?.immune) message = '№' + seat + ' залишається у грі завдяки імунітету'
  else if (suspect) message = 'Вибуває №' + seat + ' · ' + suspect.name
  else if (ballot === undefined) message = 'Підозрюваних не залишилося'
  if (!suspect || suspect.immune) record(g, message, { kind: 'verdict' })
  enter(g, s, 'RESULTS')
  g.outcome = { message, ballot }
  if (suspect && !suspect.immune) g.queue = [suspect.seat]
}
function repeatedTie(g: Game, s: Settings, best: number[], ballot: number) {
  const eligible = best.filter((n) => !player(g, n).immune)
  if (s.tiePolicy === 'none') return verdict(g, s, undefined, ballot)
  if (eligible.length === 1) return verdict(g, s, eligible[0], ballot)
  if (s.tiePolicy === 'one' && eligible.length > 1) {
    enter(g, s, 'RESULTS')
    g.outcome = { ballot, decide: best, message: 'Повторна нічия · Ведучий обирає одного гравця' }
    return
  }
  const message = eligible.length
    ? 'За повторної нічиєї вибувають ' + eligible.map((n) => '№' + n).join(', ')
    : 'Усі лідери мають імунітет. Ніхто не вибуває'
  enter(g, s, 'RESULTS')
  g.outcome = { ballot, message }
  g.queue = eligible
  if (!eligible.length) record(g, message, { kind: 'verdict' })
}
// Advance only the elapsed windows. The absolute schedule survives a restart.
export function closeVote(g: Game, s: Settings, now = Date.now()) {
  if (g.phase !== 'VOTE' || !g.timer.end || now < g.timer.end) return false
  if (g.voteQueue) {
    while (g.voteQueue.length && now >= g.timer.end) {
      g.pending = {}
      g.voteQueue.shift()
      while (g.voteQueue.length && !g.nominees.includes(g.voteQueue[0])) g.voteQueue.shift()
      if (g.voteQueue.length) g.timer.end += g.timer.seconds * 1000
    }
    if (g.voteQueue.length) return true
    delete g.voteQueue
  }
  const voters = actors(g)
  const candidates = [...g.nominees]
  const last = candidates.at(-1)
  if (!last) {
    g.votes = {}
    verdict(g, s)
    return true
  }
  const votes: Record<number, number> = {}
  const automatic: number[] = []
  for (const seat of voters) {
    const choice = g.votes[seat]
    if (choice !== undefined && candidates.includes(choice)) votes[seat] = choice
    else {
      votes[seat] = last
      automatic.push(seat)
    }
  }
  const leaders = winners(votes)
  const best = candidates.filter((n) => leaders.includes(n))
  const ballot =
    (g.ballots ??= []).push({
      day: g.day,
      revote: !!g.duel.length,
      voters,
      candidates,
      automatic,
      votes,
    }) - 1
  const pairs = voters.map((n) => '№' + n + ' → №' + votes[n] + (automatic.includes(n) ? ' (авто)' : ''))
  record(
    g,
    (g.duel.length ? 'Переголосування' : 'Голоси') + ' · ' + (pairs.join(', ') || 'немає голосів'),
    { kind: 'ballot', index: ballot },
  )
  g.votes = {}
  if (best.length > 1 && !g.duel.length) {
    g.duel = best
    g.nominees = best
    enter(g, s, 'RESULTS')
    g.outcome = {
      ballot,
      tie: true,
      message: 'Однаково голосів · ' + best.map((n) => '№' + n).join(', '),
    }
  } else if (best.length > 1) repeatedTie(g, s, best, ballot)
  else verdict(g, s, best[0], ballot)
  return true
}
function confirmTurn(g: Game, s: Settings, a: Action) {
  const phase = g.phase
  check(
    !g.turnDone && (phase === 'SPEECH' || privateTurn(g, s)),
    'Хід уже завершено або не потребує підтвердження',
  )
  const issue = nextIssue(g, s)
  check(!issue, issue)
  const participants = actors(g)
  check(phase === 'SPEECH' || participants.length, 'Немає доступної дії. Перейдіть далі.')
  const target = phase === 'SPEECH' ? g.nominated : g.night[phase]?.[participants[0]]
  check(
    (a.target === undefined || a.target === (target ?? 0)) &&
      (a.value === undefined || a.value === g.speaker),
    'Вибір змінився. Перевірте номер і підтвердьте ще раз.',
  )
  if (phase === 'SPEECH') {
    if (target) confirmNomination(g, g.speaker, target)
    else audit(g, '№' + g.speaker + ' · Без виставлення')
    delete g.nominated
    delete g.reminder
    delete g.passed
  } else {
    audit(
      g,
      phases[phase] +
        ' · Затверджено ' +
        participants.map((n) => '№' + n).join(', ') +
        ' → ' +
        (target ? '№' + target : target === 0 ? passLabel(phase).toLowerCase() : 'немає цілі'),
    )
    if (target && isInspection(phase)) {
      g.inspection = inspect(g, phase, participants[0], target)
      enter(g, s, 'CHECK')
      audit(g, 'Перевірка №' + participants[0] + ' → №' + target + ' · ' + g.inspection.result)
    }
    if (target !== undefined) g.confirmed = { phase, actors: participants, target, at: Date.now() }
  }
  g.turnDone = true
}
function revealCards(g: Game, seats: number[]) {
  const at = Date.now()
  g.dealt = [
    ...(g.dealt ?? []).filter((x) => at - x.at < dealDisplayMs),
    ...seats.map((seat) => ({ seat, at })),
  ]
}
function confirmNomination(g: Game, actor: number, target: number) {
  check(alive(player(g, target)))
  check(!nominationTaken(g, target), '№' + target + ' уже виставляли сьогодні')
  g.notice = { actor, target, at: Date.now() }
  g.nominees.push(target)
  ;(g.nominatedBy ??= {})[target] = actor
  record(g, (actor ? '№' + actor : 'Ведучий') + ' → №' + target, { kind: 'nominate', actor, target })
}
function withdraw(g: Game, s: Settings, seat: number) {
  check(canWithdraw(g, seat), 'Підозру можна зняти лише до початку голосування')
  record(g, 'Ведучий зняв підозру з №' + seat, { kind: 'withdraw', target: seat })
  if (g.nominatedBy) delete g.nominatedBy[seat]
  if (g.notice?.target === seat) {
    if (g.phase === 'SPEECH' && g.speaker === g.notice.actor) delete g.turnDone
    delete g.notice
  }
  g.nominees = g.nominees.filter((n) => n !== seat)
  if (g.phase === 'DEFENSE') {
    if (g.speaker === seat) {
      const rest = g.queue?.slice(1).filter((n) => g.nominees.includes(n)) ?? []
      if (rest.length) {
        g.queue = rest
        setSpeaker(g, s, rest[0])
        return
      }
      enter(g, s, 'DECIDE')
    } else g.queue = g.queue?.filter((n) => n !== seat)
  }
  if (g.phase === 'EXCLUSION' && !g.nominees.length) enter(g, s, 'DECIDE')
}
function next(g: Game, s: Settings) {
  const issue = nextIssue(g, s)
  check(!issue, issue)
  switch (g.phase) {
    case 'LOBBY':
      check(!g.restore, 'Завершіть відновлення кімнати')
      return deal(g, s)
    case 'DEAL':
      return startNight(g, s)
    case 'NIGHT_START': {
      const phase = firstTurn(g, g.intro)
      g.meeting = !!g.intro && phase !== 'WAKE'
      return enter(g, s, phase)
    }
    case 'DAWN':
      return enter(g, s, 'DAY')
    case 'BUZZ':
    case 'DAY':
      return enter(g, s, 'SPEECH')
    case 'SPEECH':
    case 'DEFENSE': {
      if (g.phase === 'SPEECH' && alive(player(g, g.speaker)))
        check(g.turnDone, 'Спершу підтвердьте виставлення або його відсутність')
      const queue = g.queue?.length ? g.queue : g.players.map((p) => p.seat)
      g.queue = queue.slice(queue.indexOf(g.speaker) + 1).filter((n) => alive(player(g, n)))
      if (g.queue.length) return setSpeaker(g, s, g.queue[0])
      if (g.phase === 'SPEECH') return enter(g, s, 'BEFORE_DEFENSE')
      return toBallot(g, s)
    }
    case 'BEFORE_DEFENSE':
      return g.nominees.length > 1 ? enter(g, s, 'DEFENSE') : toBallot(g, s)
    case 'DUEL':
      return toBallot(g, s)
    case 'EXCLUSION':
      return verdict(g, s, g.nominees[0])
    case 'DECIDE':
      if (g.nominees.length < 2) return toBallot(g, s)
      return enter(g, s, 'VOTE')
    case 'VOTE':
      throw Error('Голосування завершується автоматично')
    case 'FAREWELL': {
      if (alive(player(g, g.speaker))) eliminate(g, g.speaker, 'ELIMINATED_VOTE')
      g.queue = g.queue?.slice(1).filter((n) => alive(player(g, n))) ?? []
      if (g.queue.length) {
        g.resultsHidden = true
        return setSpeaker(g, s, g.queue[0])
      }
      return enter(g, s, 'RESULTS')
    }
    case 'RESULTS':
      if (g.outcome?.decide)
        return verdict(g, s, tieChoices(g).length ? g.outcome.selected : undefined, g.outcome.ballot)
      if (g.queue?.length) {
        g.queue = g.queue.filter((n) => alive(player(g, n)))
        if (g.queue.length) return enter(g, s, 'FAREWELL')
      }
      if (finish(g, s)) return
      if (g.outcome?.tie && g.duel.length > 1) return enter(g, s, 'DUEL')
      return startNight(g, s)
    case 'CHECK':
      return enter(g, s, following(g) || 'WAKE')
    case 'WAKE':
      return dawn(g, s)
    case 'GAME_OVER':
      return
    default:
      if (meeting(g, s)) {
        g.meeting = true
        const after = following(g)
        if (after) return enter(g, s, after)
        g.meeting = false
        if (!s.peaceful) return enter(g, s, firstTurn(g))
        g.sunrise = { at: Date.now(), victims: [] }
        g.intro = false
        return enter(g, s, 'DAY')
      }
      check(g.turnDone || !actors(g).length, 'Спершу підтвердьте вибір і завершіть хід')
      return enter(g, s, following(g) || 'WAKE')
  }
}
// MVP is a private, seat-bound ballot independent of the timed daytime vote.
// Eliminated players still participate. A reconnect must not create an extra vote.
function mvpBallot(g: Game, me: number, online: number[]) {
  const voters = [0, ...g.players.filter((p) => p.status !== 'LEFT').map((p) => p.seat)]
  const poll = g.mvpPoll ?? {
    round: 1,
    candidates: g.players.map((p) => p.seat),
    votes: {} as Record<number, number>,
  }
  const waiting = voters.filter((n) => poll.votes[n] === undefined)
  const cast = Object.keys(poll.votes).length
  return {
    round: poll.round,
    candidates: poll.candidates,
    voted: poll.votes[me],
    cast,
    total: cast + waiting.length,
    canClose:
      me === 0 &&
      cast >= 2 &&
      waiting.length > 0 &&
      waiting.every((n) => n !== 0 && !online.includes(n)),
  }
}
function voteMvp(g: Game, me: number, a: Action, online: number[]) {
  check(inDiscussion(g) && !g.mvp, 'Голосування за MVP недоступне')
  const ballot = mvpBallot(g, me, online)
  check(a.value === ballot.round, 'Тур голосування вже змінився')
  const poll = (g.mvpPoll ??= { round: ballot.round, candidates: ballot.candidates, votes: {} })
  if (a.type === 'closeMvp') {
    check(ballot.canClose, 'Зачекайте на голоси учасників за столом')
  } else {
    const target = a.target
    check(me === 0 || player(g, me).status !== 'LEFT')
    check(!ballot.voted && a.seat === undefined, 'Голос можна віддати лише один раз')
    check(
      target && target !== me && ballot.candidates.includes(target),
      'Оберіть іншого гравця з переліку',
    )
    poll.votes[me] = target
    if (ballot.cast + 1 < ballot.total) return
  }
  const leaders = winners(poll.votes).sort((a, b) => a - b)
  if (leaders.length > 1) {
    g.mvpPoll = { round: poll.round + 1, candidates: leaders, votes: {} }
    record(g, 'Нічия за MVP · Переголосування між №' + leaders.join(', №'))
    return
  }
  const votes = Object.values(poll.votes)
  g.mvp = leaders[0]
  g.mvpResult = { at: Date.now(), count: votes.filter((n) => n === g.mvp).length, total: votes.length }
  delete g.mvpPoll
  record(
    g,
    'MVP · №' + g.mvp + ' · ' + player(g, g.mvp).name + ' · ' + g.mvpResult.count + ' з ' + votes.length,
  )
}
export function apply(
  g: Game,
  s: Settings,
  me: number,
  a: Action,
  online: number[] = g.players.map((p) => p.seat),
) {
  const host = me === 0,
    seat = host ? a.seat : me,
    val = a.value
  check(host || me > 0)
  if (a.step !== undefined) check(a.step === stepId(g), 'Хід уже змінився. Перевірте поточний етап.')
  if (a.type === 'mvp' || a.type === 'closeMvp') return voteMvp(g, me, a, online)
  if (a.type === 'passNomination' || a.type === 'nominate') {
    const speech = g.phase === 'SPEECH'
    check(!g.turnDone && (speech || (!host && g.phase === 'DAY')), 'Виставлення вже завершено')
    check(host || (alive(player(g, me)) && (!speech || g.speaker === me)))
    const actor = speech ? g.speaker : me
    if (speech) check(alive(player(g, actor)))
    const cancel = a.type === 'passNomination'
    const target = a.target
    if (!cancel) {
      check(target && alive(player(g, target)))
      check(target !== actor, 'Оберіть іншого гравця')
      check(
        !nominationTaken(g, target),
        '№' + target + ' уже виставляли сьогодні. Оберіть іншого гравця.',
      )
      if (!speech)
        check(
          !g.dayPicks?.some((x) => x.target === target && x.actor !== actor),
          '№' + target + ' уже обрали для виставлення',
        )
    }
    if (!speech) {
      g.dayPicks = (g.dayPicks ?? []).filter((x) => x.actor !== actor)
      if (!cancel && target) g.dayPicks.push({ actor, target })
    } else {
      if (cancel) check(!nominationRequired(g, s), 'Перший промовець має виставити іншого гравця')
      g.nominated = cancel ? undefined : target
      g.passed = cancel
      delete g.reminder
    }
    audit(
      g,
      (host ? 'Ведучий за ' : '') +
        '№' +
        actor +
        (cancel ? ' · Вибір скасовано' : ' · Пропонує №' + target),
    )
    return
  }
  if (['pick', 'accept', 'cancel', 'clear'].includes(a.type)) {
    check(!g.turnDone && (g.phase === 'VOTE' || privateTurn(g, s)))
    if (g.phase === 'VOTE') check(Date.now() < g.timer.end, 'Час голосування минув')
    check(seat && !blocked(g, seat, g.phase), 'Дію заблоковано спокусницею')
    check(actors(g).includes(seat))
    const mode = g.phase === 'VOTE' ? s.dayMode : s.nightMode
    const votes = g.phase === 'VOTE' ? g.votes : (g.night[g.phase] ??= {})
    const trace = (kind: NightStep['kind'], target?: number) => {
      const label = {
        clear: 'Скинуто',
        pick: 'Вибір',
        accept: 'Підтверджено',
        cancel: 'Відхилено',
        propose: 'Пропозиція',
      }
      audit(
        g,
        (host ? 'Ведучий за ' : '') +
          '№' +
          seat +
          ' · ' +
          label[kind] +
          (target === undefined ? '' : target ? ' → №' + target : ' · ' + passLabel(g.phase)),
      )
      if (g.phase === 'VOTE') return
      const steps = (g.nightSteps ??= [])
      steps.push({ actor: seat, kind, target })
      if (steps.length > 30) steps.shift()
    }
    if (a.type === 'clear') {
      check(host)
      check(!g.voteQueue || votes[seat] === undefined, 'Уже зарахований голос не можна змінити')
      trace('clear', g.pending[seat] ?? votes[seat])
      delete votes[seat]
      delete g.pending[seat]
      return
    }
    const target = a.type === 'pick' ? a.target : g.pending[seat]
    check(target !== undefined && targets(g, s, seat).includes(target), 'Недоступна ціль')
    if (a.type !== 'pick') {
      check((!host || a.type === 'accept') && (g.phase !== 'VOTE' || mode === 'HOST_ASSISTED'))
      check(a.target === target, 'Ведучий змінив вибір. Перевірте нову ціль.')
      delete g.pending[seat]
      if (a.type === 'cancel') return trace('cancel', target)
    } else {
      check(host || mode === 'AUTO')
      if (host && (g.phase !== 'VOTE' || mode === 'HOST_ASSISTED')) {
        g.pending[seat] = target
        trace('propose', target)
        return
      }
    }
    delete g.pending[seat]
    votes[seat] = target
    trace(a.type === 'accept' ? 'accept' : 'pick', target)
    return
  }
  check(host, 'Лише для ведучого')
  switch (a.type) {
    case 'confirmTurn':
      return confirmTurn(g, s, a)
    case 'resultsVisible':
      check((g.phase === 'RESULTS' || g.phase === 'FAREWELL') && typeof val === 'boolean')
      g.resultsHidden = !val
      return
    case 'withdrawNomination':
      check(seat && val === true, 'Підтвердьте зняття підозри')
      return withdraw(g, s, seat)
    case 'tieBreak':
      check(g.phase === 'RESULTS' && g.outcome?.decide && a.target && tieChoices(g).includes(a.target))
      audit(g, 'Вибір після нічиєї · №' + a.target)
      g.outcome.selected = a.target
      return
    case 'remind':
      check(
        g.phase === 'SPEECH' &&
          !g.turnDone &&
          g.speaker === seat &&
          !g.nominated &&
          !g.passed &&
          alive(player(g, seat)),
      )
      audit(g, 'Нагадування гравцю №' + seat)
      g.reminder = true
      return
    case 'immune':
      check(canSetImmunity(g) && seat && typeof val === 'boolean' && alive(player(g, seat)))
      audit(g, '№' + seat + (val ? ' · Надано імунітет' : ' · Імунітет знято'))
      player(g, seat).immune = val
      return
    case 'next':
      return next(g, s)
    case 'restoreDay':
    case 'restoreFirst':
    case 'restoreStatus':
    case 'restoreRole':
    case 'restoreStart': {
      const draft = g.restore
      check(g.phase === 'LOBBY' && draft)
      if (a.type === 'restoreDay') {
        check(typeof val === 'number' && Number.isInteger(val) && val >= 1 && val <= 999)
        draft.day = val
      } else if (a.type === 'restoreFirst') {
        if (seat) player(g, seat)
        draft.first = seat
      } else if (a.type === 'restoreStart') {
        check(val === 'DAY' || val === 'MAFIA')
        check(g.players.length >= 2, 'Потрібно хоча б двоє учасників')
        g.day = draft.day
        for (const p of g.players) {
          const assignment = draft.assignments[p.mediaSeat ?? p.seat]
          check(assignment?.role, 'Оберіть роль для кожного учасника')
          assign(g, p, assignment.role)
          p.status = assignment.status ?? 'ALIVE'
          if (p.status === 'ELIMINATED_FOULS') p.fouls = s.fouls
        }
        for (const r of ['don', 'sheriff', 'doctor', 'maniac', 'escort'])
          check(g.players.filter((p) => p.role === r).length <= 1, 'Перевірте унікальні ролі')
        check(g.players.some(alive), 'Немає активних гравців')
        if (draft.first) check(alive(player(g, draft.first)), 'Оберіть активного промовця')
        g.first = (draft.first ?? 1) - 1
        g.nightNumber = g.day
        g.restored = true
        delete g.restore
        record(g, 'Партію відновлено ведучим', { kind: 'restore' })
        if (maniacWins(g.players.filter(alive))) return finish(g, s)
        if (val === 'DAY') enter(g, s, 'DAY')
        else startNight(g, s)
      } else {
        const p = player(g, seat)
        const assignment = (draft.assignments[p.mediaSeat ?? p.seat] ??= {})
        check(typeof val === 'string')
        if (a.type === 'restoreStatus') {
          check(val !== 'LEFT' && Object.hasOwn(statuses, val))
          assignment.status = val as Status
        } else {
          check(Object.hasOwn(roles, val))
          assignment.role = val as Role
        }
      }
      return
    }
    case 'manualDeal':
      check(g.phase === 'LOBBY' && !g.restore)
      return deal(g, s, true)
    case 'give':
      check(seat)
      give(g, s, player(g, seat), val)
      return revealCards(g, [seat])
    case 'dealRest':
      check(g.phase === 'DEAL')
      check(g.players.some((p) => !p.role))
      return autoDeal(g, s)
    case 'swapRoles': {
      const target = a.target
      check(
        g.phase === 'DEAL' &&
          seat &&
          target &&
          seat !== target &&
          g.draft?.includes(seat) &&
          g.draft.includes(target),
      )
      const from = player(g, seat),
        to = player(g, target)
      ;[from.role, to.role] = [to.role, from.role]
      ;[from.portrait, to.portrait] = [to.portrait, from.portrait]
      audit(g, 'Обмін ролями · №' + seat + ' ↔ №' + target)
      return
    }
    case 'reshuffle':
      check(g.phase === 'DEAL' && g.draft?.length)
      for (const n of g.draft) clearRole(player(g, n))
      autoDeal(g, s)
      return
    case 'buzz':
      check(canBuzz(g))
      return enter(g, s, 'BUZZ')
    case 'openFloor':
      check(floorControl(g.phase) && typeof val === 'boolean')
      audit(g, val ? 'Вільна розмова' : 'Слово за чергою')
      g.openFloor = val
      delete g.interjection
      return
    case 'interject': {
      check(
        floorControl(g.phase) && !g.openFloor && seat && !hasFloor(g, seat) && typeof val === 'boolean',
      )
      const p = player(g, seat)
      check(alive(p) && !p.muted, 'Спершу дозвольте мікрофон гравцю')
      check(val || g.interjection === seat)
      audit(g, (val ? 'Додаткове слово №' : 'Слово відкликано у №') + seat)
      g.interjection = val ? seat : undefined
      return
    }
    case 'speaker': {
      check(g.phase === 'SPEECH' && seat && alive(player(g, seat)))
      check(!nextIssue(g, s), nextIssue(g, s))
      check(seat !== g.speaker)
      check(g.turnDone, 'Спершу підтвердьте виставлення або його відсутність')
      const pending = g.queue?.filter((n) => n !== seat && n !== g.speaker) ?? []
      g.queue = [seat, ...pending]
      return setSpeaker(g, s, seat)
    }
    case 'nightMode':
      check(typeof val === 'string' && val !== 'HOST_MANUAL' && Object.hasOwn(modes, val))
      s.nightMode = val as Settings['nightMode']
      audit(g, 'Нічні ходи · ' + modes[s.nightMode])
      return
    case 'muteAll':
    case 'hideAll':
      check(typeof val === 'boolean')
      if (a.type === 'muteAll' && val) delete g.interjection
      audit(
        g,
        (a.type === 'muteAll' ? 'Мікрофони' : 'Камери') +
          (val ? ' вимкнено' : ' дозволено') +
          ' для всіх',
      )
      for (const p of g.players)
        if (alive(p) || inDiscussion(g)) p[a.type === 'muteAll' ? 'muted' : 'hidden'] = val
      return
    case 'muted':
    case 'hidden':
      check(typeof val === 'boolean')
      if (a.type === 'muted' && val && g.interjection === seat) delete g.interjection
      audit(
        g,
        '№' +
          seat +
          ' · ' +
          (a.type === 'muted' ? 'Мікрофон' : 'Камера') +
          (val ? ' · Вимкнено' : ' · Дозволено'),
      )
      player(g, seat)[a.type] = val
      return
    case 'level':
      check(typeof val === 'number' && val >= 0 && val <= 150)
      player(g, seat).level = val
      return
    case 'streamer':
      if (seat) check(!['ELIMINATED_DISCONNECT', 'LEFT'].includes(player(g, seat).status))
      g.streamer = seat
      audit(g, seat ? 'Стрімер · №' + seat : 'Стрімера знято')
      return
    case 'winner':
      check(!['LOBBY', 'DEAL'].includes(g.phase) && typeof val === 'string' && val.length > 0)
      finish(g, s, val)
      break
    case 'discussion':
      check(g.phase === 'GAME_OVER' && g.obsFinale === true)
      g.obsFinale = false
      // Discussion unlocks cameras. A host's explicit mic blocks still apply.
      for (const p of g.players) p.hidden = false
      return
    case 'obsStats':
      check(inDiscussion(g) && typeof val === 'boolean')
      g.obsStats = val
      audit(g, val ? 'Статистику виведено в OBS' : 'Статистику в OBS приховано')
      return
    case 'fouls': {
      check(!['LOBBY', 'DEAL'].includes(g.phase))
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
      check(!['LOBBY', 'DEAL'].includes(g.phase))
      check(seat && typeof val === 'string' && val !== 'LEFT' && Object.hasOwn(statuses, val))
      eliminate(g, seat, val as Status)
      if (val === 'ALIVE' && player(g, seat).fouls === s.fouls) player(g, seat).fouls = s.fouls - 1
      if (g.phase !== 'GAME_OVER' && maniacWins(g.players.filter(alive))) finish(g, s)
      break
    case 'role':
      check(
        g.restored &&
          g.phase !== 'LOBBY' &&
          g.phase !== 'DEAL' &&
          typeof val === 'string' &&
          Object.hasOwn(roles, val),
      )
      assign(g, player(g, seat), val as Role)
      break
    case 'timer': {
      check(
        !nights.includes(g.phase) &&
          !['VOTE', 'BEFORE_DEFENSE', 'DECIDE', 'RESULTS', 'WAKE', 'EXCLUSION'].includes(g.phase),
      )
      const duration = g.phase === 'BUZZ' ? 60 : speechDuration(g.phase, s)
      const t = g.timer
      audit(
        g,
        'Таймер · ' +
          (val === 'reset'
            ? 'Скидання'
            : val === 'add'
              ? '+15 с'
              : t.end > Date.now()
                ? 'Пауза'
                : 'Старт'),
      )
      if (val === 'reset') g.timer = { seconds: duration, end: 0 }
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
        if (t.end || !t.seconds) t.seconds = duration
        t.end = Date.now() + 1000 * t.seconds
      }
      break
    }
    case 'music':
    case 'obsNight':
    case 'spoilers':
    case 'compat':
    case 'effects':
      s[a.type] = !s[a.type]
      audit(
        g,
        {
          music: 'Музика',
          obsNight: 'Нічні дії в OBS',
          spoilers: 'Денні ролі в OBS',
          compat: 'Сумісність',
          effects: 'Ефекти',
        }[a.type] + (s[a.type] ? ' · Увімкнено' : ' · Вимкнено'),
      )
      break
    default:
      throw Error('Невідома команда')
  }
}
// Resolve visibility before serialization. In particular, daytime OBS spoilers
// never grant access to night decisions. Teammates agree via the current vote,
// but their private inspections and individual visit results stay separate.
function nightMarks(g: Game, s: Settings, user: User, me: number) {
  const night = g.nightNumber || g.day
  const duringNight = nights.includes(g.phase) || g.phase === 'WAKE'
  if ((user !== 'play' && !duringNight) || (user === 'broadcast' && !s.obsNight)) return []
  const marks: NightMark[] = []
  function add(
    actor: number,
    phase: Phase,
    target: number,
    state: NightMark['state'],
    result?: string,
    round = night,
  ) {
    if (!target || (user === 'play' && actor !== me)) return
    const same = marks.find(
      (m) =>
        m.night === round &&
        m.phase === phase &&
        m.target === target &&
        m.state === state &&
        m.result === result,
    )
    if (same) same.actors.push(actor)
    else marks.push({ night: round, phase, target, actors: [actor], state, result })
  }
  for (const [actor, visits] of Object.entries(g.history ?? {})) {
    for (const visit of visits) {
      if (user !== 'play' && visit.night !== night) continue
      add(+actor, visit.phase, visit.target, 'confirmed', visit.result, visit.night)
    }
  }
  if (duringNight && !meeting(g, s)) {
    for (const phase of nightTurns) {
      const moves = g.night[phase] ?? {}
      const current = phase === g.phase
      for (const [actor, target] of Object.entries(current ? { ...moves, ...g.pending } : moves)) {
        // An inspection enters history as soon as its result is shown.
        if (g.history?.[+actor]?.some((x) => x.night === night && x.phase === phase)) continue
        add(
          +actor,
          phase,
          target,
          !current || g.turnDone ? 'confirmed' : g.pending[+actor] !== undefined ? 'proposal' : 'choice',
        )
      }
    }
  }
  return marks.reverse()
}
export function project(g: Game, s: Settings, user: User, me: number, online: number[]) {
  const host = user === 'host',
    finished = g.phase === 'GAME_OVER',
    air = user === 'broadcast' && onAirRoles(finished && g.obsFinale ? 'DAY' : g.phase, s),
    all = host || (user === 'broadcast' ? air : finished)
  const viewer = g.players.find((p) => p.seat === me)
  const mob = g.phase !== 'DEAL' && isMob(viewer?.role)
  function visibleRole(p: Player) {
    if (host || inDiscussion(g)) return p.role
    if (g.phase === 'DEAL' && (g.draft?.includes(p.seat) || user === 'broadcast')) return
    // Night and day visibility apply independently, including eliminated seats.
    if (user === 'broadcast') return air ? p.role : undefined
    if (p.seat === me || (mob && isMob(p.role))) return p.role
    if (!alive(p)) {
      if (viewer && !alive(viewer) && s.reveal) return p.role
      // A Don identifies the sheriff exactly. A sheriff learns the faction,
      // not whether the person is the Don. That clue stays in private history.
      if (g.history?.[me]?.some((x) => x.target === p.seat && x.result === 'Шериф'))
        return 'sheriff' as const
      if (g.history?.[me]?.some((x) => x.target === p.seat && x.result === 'Маніяк'))
        return 'maniac' as const
    }
  }
  const vote = g.phase === 'VOTE',
    turn = vote || privateTurn(g, s)
  const active = turn || meeting(g, s) ? actors(g) : []
  const blockedActors = turn
    ? phaseSeats(g).filter((n) => (host || air || n === me) && blocked(g, n, g.phase))
    : []
  const actions = vote ? g.votes : g.night[g.phase] || {}
  const team = g.phase === 'MAFIA' && active.includes(me) && mob
  const own = (map: Record<number, number>) => (map[me] !== undefined ? { [me]: map[me] } : {})
  const roster = [...g.players, { name: 'Ведучий', seat: 0, status: 'ALIVE', fouls: 0 } as Player]
  return {
    phase: g.phase,
    sunrise: g.sunrise,
    notice: g.notice,
    turnDone: host || air || g.phase === 'SPEECH' || active.includes(me) ? g.turnDone : undefined,
    resultsHidden: g.resultsHidden,
    buzzAt: g.buzzAt,
    obsFinale: finished ? g.obsFinale : undefined,
    // The public winner banner has its own roster. Keep the underlying seats in daytime mode.
    finaleRoles:
      finished && g.obsFinale
        ? Object.fromEntries(g.players.flatMap((p) => (p.role ? [[p.seat, p.role]] : [])))
        : undefined,
    obsStats: finished && user !== 'play' ? g.obsStats : undefined,
    // Only finalized cards, and only on a broadcast authorized for night reveals.
    dealCards:
      user === 'broadcast' &&
      s.obsNight &&
      (g.phase === 'DEAL' || (g.phase === 'NIGHT_START' && g.intro) || meeting(g, s))
        ? g.dealt?.flatMap(({ seat, at }) => {
            const p = g.players.find((x) => x.seat === seat)
            return p?.role &&
              !g.draft?.includes(seat) &&
              Date.now() - at < dealDisplayMs &&
              (alive(p) || s.spoilers)
              ? [
                  {
                    seat,
                    at,
                    role: p.role,
                    ...(p.portrait !== undefined ? { portrait: p.portrait } : {}),
                  },
                ]
              : []
          })
        : undefined,
    nominatedBy: g.nominatedBy,
    voteQueue: g.voteQueue,
    outcome:
      host || !g.outcome?.decide ? g.outcome : { message: g.outcome.message, ballot: g.outcome.ballot },
    winning:
      host && g.phase === 'RESULTS' && !g.outcome?.decide && !g.queue?.some((n) => alive(player(g, n)))
        ? !!winnerOf(g)
        : undefined,
    nightSteps: host || air ? g.nightSteps : undefined,
    confirmed: g.confirmed && (host || air || g.confirmed.actors.includes(me)) ? g.confirmed : undefined,
    draft: host ? g.draft : undefined,
    inspection: host || air || me === g.inspection?.actor ? g.inspection : undefined,
    restored: g.restored,
    restore: host ? g.restore : undefined,
    day: g.day,
    broadcasting: online.includes(-1),
    publishing:
      me < 0
        ? undefined
        : {
            mic: talking(g, me, online.includes(-1)),
            camera: cameraAllowed(g, me, online.includes(-1)),
          },
    speaker: g.speaker,
    interjection: g.interjection,
    openFloor: g.openFloor,
    ballots: g.ballots,
    streamer: g.streamer,
    queue: g.queue,
    first: g.first,
    proposals:
      g.phase === 'DAY'
        ? [...new Set(g.dayPicks?.map((x) => x.target))]
        : g.nominated
          ? [g.nominated]
          : undefined,
    intro: g.intro,
    meeting: meeting(g, s),
    nominated:
      g.phase === 'DAY'
        ? g.dayPicks?.find((x) => x.actor === me)?.target
        : host || me === g.speaker
          ? g.nominated
          : undefined,
    passed: host || me === g.speaker ? g.passed : undefined,
    reminder: host || me === g.speaker ? g.reminder : undefined,
    nightNumber: g.nightNumber,
    blockedActors,
    blocked:
      (user === 'play' &&
        (g.phase !== 'ESCORT' || g.turnDone) &&
        (nights.includes(g.phase) || g.phase === 'WAKE') &&
        Object.values(g.night.ESCORT ?? {}).includes(me)) ||
      undefined,
    history: g.history?.[me] || [],
    nightMarks: finished ? [] : nightMarks(g, s, user, me),
    dealOptions: host && g.phase === 'DEAL' ? [...new Set(remaining(g, s))] : undefined,
    nextIssue: host ? nextIssue(g, s) : undefined,
    nextNight:
      host && nights.includes(g.phase)
        ? g.phase === 'NIGHT_START'
          ? firstTurn(g, g.intro)
          : following(g)
        : undefined,
    nightSummary:
      (host || air) && g.phase === 'WAKE'
        ? nightTurns.flatMap((phase) =>
            Object.entries(g.night[phase] || {}).map(
              ([actor, t]) =>
                phases[phase] + ' · №' + actor + ' → ' + (t ? '№' + t : passLabel(phase).toLowerCase()),
            ),
          )
        : undefined,
    targetsByActor:
      host && turn && !g.turnDone
        ? Object.fromEntries(active.map((n) => [n, targets(g, s, n)]))
        : undefined,
    nominees: g.nominees,
    duel: g.duel,
    timer: g.timer,
    log: host ? g.log : g.log.filter((x) => !x.hostOnly),
    mvp: g.mvp,
    mvpResult: finished ? g.mvpResult : undefined,
    mvpBallot: inDiscussion(g) && !g.mvp && user !== 'broadcast' ? mvpBallot(g, me, online) : undefined,
    winner: g.winner,
    me,
    user,
    settings: s,
    serverTime: Date.now(),
    intel: g.intel[me] || [],
    votes: g.votes,
    actors:
      (host || air) && nights.includes(g.phase)
        ? g.inspection
          ? [g.inspection.actor]
          : actors(g)
        : all || vote || team
          ? active
          : active.filter((n) => n === me),
    targets: turn && !g.turnDone && active.includes(me) ? targets(g, s, me) : [],
    actions: all || vote || team ? actions : own(actions),
    pending: host || (air && !vote) ? g.pending : own(g.pending),
    players: roster.map((p) => ({
      ...p,
      role: visibleRole(p),
      portrait: visibleRole(p) ? p.portrait : undefined,
      online: online.includes(p.seat),
      visible: canSee(g, me, p.seat),
      camera: cameraAllowed(g, p.seat, user === 'broadcast') && canSee(g, me, p.seat),
      mic: talking(g, p.seat, user === 'broadcast') && canSee(g, me, p.seat),
    })),
  } satisfies Omit<View, 'id' | 'codec' | 'undo' | 'redo'>
}
