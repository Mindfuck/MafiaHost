import test from 'node:test'
import { LinkBudget } from '../client/src/connection'
import assert from 'node:assert/strict'
import { apply, closeVote, exclude, lobby, project, winners } from '../server/game'
import {
  studioPortraits,
  cameraAllowed,
  canSee,
  preset,
  phaseLabel,
  stepId,
  talking,
  type Action,
  type Role,
} from '../shared/model'
import { SignalRequest, TrackSource, TrackType } from '@livekit/protocol'
import { filterSignal } from '../server/media'

function table() {
  const s = preset(1),
    g = lobby(s)
  const deck: Role[] = ['don', 'mafia', 'sheriff', 'doctor', 'escort', 'civil', 'civil', 'civil']
  g.players = deck.map((role, i) => ({
    seat: i + 1,
    name: 'Test ' + i,
    role,
    fouls: 0,
    status: 'ALIVE',
  }))
  g.phase = 'MAFIA'
  const act = (type: string, extra: Partial<Action> = {}, me = 0) => apply(g, s, me, { type, ...extra })
  return { g, s, act }
}
test('a complete classic deal is unique per seat and matches the preset', () => {
  const { g } = table(),
    s = preset()
  g.phase = 'LOBBY'
  for (const seat of [9, 10]) g.players.push({ seat, name: 'Guest', status: 'ALIVE', fouls: 0 })
  apply(g, s, 0, { type: 'next' })
  assert.equal(g.phase, 'DEAL')
  assert.deepEqual(g.players.map((x) => x.role).sort(), [
    'civil',
    'civil',
    'civil',
    'civil',
    'civil',
    'civil',
    'don',
    'mafia',
    'mafia',
    'sheriff',
  ])
  apply(g, s, 0, { type: 'next' })
  assert.throws(() => apply(g, s, 1, { type: 'pick', target: 4 }))
  assert.equal(g.phase, 'NIGHT_START')
  const start = project(g, s, 'host', 0, [])
  assert.equal(start.meeting, false)
  assert.deepEqual(start.actors, [])
  assert.equal(start.nextNight, 'DON')
  assert.equal(start.timer.end, 0)
  assert.ok(g.players.every((p) => !talking(g, p.seat)))
  apply(g, s, 0, { type: 'next', step: stepId(start) })
  assert.throws(() => apply(g, s, 0, { type: 'next', step: stepId(start) }), /змінився/)
  for (const phase of ['DON', 'MAFIA', 'SHERIFF']) {
    assert.equal(g.phase, phase)
    assert.equal(g.meeting, true)
    apply(g, s, 0, { type: 'next' })
  }
  assert.equal(g.phase, 'DAY')
})
test('night subscriptions and per-socket private state do not reveal checks', () => {
  const { g, s, act } = table()
  assert.ok(canSee(g, 1, 2) && canSee(g, 3, 0) && canSee(g, 0, 3))
  s.obsNight = false
  assert.ok(!canSee(g, 3, 1) && !canSee(g, 2, 3))
  act('pick', { target: 5 }, 1)
  assert.deepEqual(project(g, s, 'play', 3, []).actions, {})
  assert.deepEqual(project(g, s, 'broadcast', -1, []).actors, [])
  assert.equal(project(g, s, 'play', 3, []).players.filter((x) => x.role).length, 1)
  assert.equal(project(g, s, 'broadcast', -1, []).players.filter((x) => x.role).length, 0)
  assert.throws(() => act('next'), /вибір/)
  act('pick', { target: 6 }, 2)
  assert.throws(() => act('next'), /однакову/)
  assert.deepEqual(project(g, s, 'play', 1, []).actions, { 1: 5, 2: 6 })
  act('pick', { target: 5 }, 2)
  s.spoilers = true
  assert.ok(!project(g, s, 'broadcast', -1, []).players.some((p) => p.role))
  s.obsNight = true
  assert.equal(project(g, s, 'broadcast', -1, []).players.filter((x) => x.role).length, 8)
  assert.throws(() => act('role', { seat: 1, value: 'civil' }, 3))
  assert.throws(() => act('pick', { target: 9 }, 1))
  act('confirmTurn')
  act('next')
  act('pick', { target: 1 }, 5)
  act('confirmTurn')
  act('next')
  assert.equal(g.phase, 'DON')
  act('next')
  assert.equal(g.phase, 'SHERIFF')
  assert.throws(() => act('pick', { target: 3 }, 1))
  assert.throws(() => act('pick', { seat: 1, target: 3 }))
  assert.equal(project(g, s, 'play', 1, []).blocked, true)
  assert.equal(project(g, s, 'play', 6, []).blocked, undefined)
  act('pick', { target: 2 }, 3)
  act('confirmTurn')
  assert.equal(g.phase, 'CHECK')
  assert.equal(project(g, s, 'play', 3, []).inspection?.result, 'Мафія')
  assert.equal(project(g, s, 'play', 2, []).inspection, undefined)
  assert.equal(project(g, s, 'host', 0, []).inspection?.actor, 3)
  act('next')
  act('pick', { target: 5 }, 4)
  act('confirmTurn')
  act('next')
  assert.equal(g.phase, 'WAKE')
  assert.equal(project(g, s, 'play', 3, []).nightSummary, undefined)
  act('next')
  assert.equal(g.phase, 'DAWN')
  assert.equal(g.players[4].status, 'ALIVE')
  assert.match(g.intel[3][0], /мафія/)
  assert.equal(g.intel[3].length, 1)
  assert.equal(g.intel[1], undefined)
  assert.deepEqual(project(g, s, 'play', 6, []).intel, [])
})
test('assisted votes, manual corrections, tie and re-vote', () => {
  const { g, s, act } = table()
  g.phase = 'DECIDE'
  s.dayMode = 'HOST_ASSISTED'
  g.nominees = [2, 3]
  act('next')
  act('pick', { seat: 3, target: 2 })
  assert.throws(() => act('pick', { target: 1 }, 3))
  assert.throws(() => act('accept', {}, 4))
  act('cancel', { target: 2 }, 3)
  assert.deepEqual(g.votes, {})
  act('pick', { seat: 3, target: 2 })
  act('accept', { target: 2 }, 3)
  s.dayMode = 'HOST_MANUAL'
  act('pick', { seat: 1, target: 3 })
  assert.deepEqual(winners(g.votes).sort(), [2, 3])
  for (const n of [2, 4, 5]) act('pick', { seat: n, target: 2 })
  assert.ok(closeVote(g, s, g.timer.end))
  assert.equal(g.phase, 'RESULTS')
  assert.ok(g.outcome?.tie)
  act('next')
  assert.equal(g.phase, 'DUEL')
  act('next')
  assert.equal(g.phase, 'DECIDE')
  act('next')
  assert.deepEqual(g.votes, {})
  assert.throws(() => act('pick', { seat: 1, target: 4 }))
  for (const seat of [1, 3, 5, 6, 7]) act('pick', { seat, target: 2 })
  assert.ok(closeVote(g, s, g.timer.end))
  assert.equal(g.players[1].status, 'ALIVE')
  act('next')
  assert.equal(g.phase, 'FAREWELL')
  assert.equal(g.speaker, 2)
  act('next')
  assert.equal(g.players[1].status, 'ELIMINATED_VOTE')
})
test('speech, fouls, disconnect, resurrection and game over', () => {
  const { s, g, act } = table()
  g.phase = 'DAY'
  act('next')
  assert.ok(talking(g, 1) && !talking(g, 2))
  assert.throws(() => act('next'), /промовець/)
  act('nominate', { target: 2 }, 1)
  act('confirmTurn')
  act('next')
  assert.ok(!talking(g, 1) && talking(g, 2))
  act('fouls', { value: 4, seat: 2 })
  assert.ok(!talking(g, 2))
  act('status', { seat: 2, value: 'ALIVE' })
  assert.ok(talking(g, 2))
  act('status', { seat: 2, value: 'ELIMINATED_DISCONNECT' })
  g.phase = 'DECIDE'
  s.dayMode = 'AUTO'
  g.nominees = [3, 1]
  act('next')
  act('pick', { target: 1 }, 6)
  assert.ok(closeVote(g, s, g.timer.end))
  assert.ok(!project(g, s, 'host', 0, []).winning)
  act('next')
  assert.equal(g.phase, 'FAREWELL')
  assert.ok(talking(g, 1))
  act('next')
  assert.ok(project(g, s, 'host', 0, []).winning)
  act('next')
  assert.equal(g.winner, 'Перемога міста')
  act('discussion')
  for (let n = 0; n <= 8; n++) act('mvp', { target: n === 3 ? 2 : 3, value: 1 }, n)
  assert.equal(g.mvp, 3)
  assert.equal(project(g, s, 'play', 6, []).players.filter((p) => p.role).length, 8)
})
test('proxy discards client subscription changes and disallowed audio', () => {
  const sub = new SignalRequest({
    message: { case: 'subscription', value: { trackSids: ['TR_test'], subscribe: true } },
  }).toBinary()
  assert.equal(filterSignal(sub, true), undefined)
  const sync = new SignalRequest({
    message: { case: 'syncState', value: { subscription: { subscribe: true, trackSids: ['TR_test'] } } },
  }).toBinary()
  assert.deepEqual(SignalRequest.fromBinary(filterSignal(sync, true)!).toJson(), { syncState: {} })
  const audio = new SignalRequest({
    message: { case: 'addTrack', value: { type: TrackType.AUDIO, source: TrackSource.MICROPHONE } },
  }).toBinary()
  assert.equal(filterSignal(audio, false), undefined)
  assert.ok(filterSignal(audio, true))
})

test('exclusion removes an undealt guest but keeps a dealt seat and skips their speech', () => {
  const { g, s } = table()
  g.phase = 'SPEECH'
  g.speaker = 3
  g.nominees = [3, 4]
  g.duel = [3, 4]
  g.pending = { 3: 4, 1: 3 }
  g.votes = { 1: 3, 3: 5, 2: 4 }
  g.night = { MAFIA: { 1: 3 } }
  exclude(g, s, 3)
  assert.equal(g.players[2].status, 'ELIMINATED_DISCONNECT')
  assert.equal(g.players[2].role, 'sheriff')
  assert.equal(g.speaker, 4)
  assert.deepEqual(g.nominees, [4])
  assert.deepEqual(g.duel, [4])
  assert.deepEqual(g.pending, {})
  assert.deepEqual(g.votes, { 2: 4 })
  assert.deepEqual(g.night.MAFIA, {})
  assert.equal(talking(g, 3), false)
  g.phase = 'LOBBY'
  exclude(g, s, 3)
  assert.ok(!g.players.some((p) => p.seat === 3))
})
test('next living player opens each round and nominees defend for 30s in order', () => {
  const { s, g, act } = table()
  g.phase = 'DAY'
  act('next')
  assert.throws(() => act('nominate', { target: 1 }, 1))
  assert.throws(() => act('nominate', { target: 6 }, 3))
  act('nominate', { target: 7 }, 1)
  act('confirmTurn')
  act('next')
  act('nominate', { target: 3 }, 2)
  for (let i = 2; i <= 8; i++) {
    act('confirmTurn')
    act('next')
  }
  assert.equal(g.phase, 'BEFORE_DEFENSE')
  assert.equal(g.speaker, 0)
  act('next')
  assert.equal(g.phase, 'DEFENSE')
  assert.equal(g.speaker, 7)
  assert.equal(g.timer.seconds, 30)
  assert.ok(talking(g, 7) && !talking(g, 3))
  g.timer.end = Date.now() - 1000
  assert.equal(g.speaker, 7)
  act('next')
  assert.equal(g.speaker, 3)
  act('next')
  assert.equal(g.phase, 'DECIDE')
  assert.throws(() => act('pick', { target: 3 }, 1))
  act('next')
  assert.equal(g.phase, 'VOTE')
  assert.deepEqual(project(g, s, 'play', 2, []).targets, [3, 7])
  g.phase = 'DAY'
  g.players[1].status = 'DEAD'
  act('next')
  assert.deepEqual(g.queue, [3, 4, 5, 6, 7, 8, 1])
  s.mustNominate = false
  act('confirmTurn')
  act('next')
  assert.equal(g.speaker, 4)
})

test('partial deal, private roles, host blocks, observer-only streamer and permissions', () => {
  const { g, s, act } = table()
  g.phase = 'LOBBY'
  act('manualDeal')
  assert.ok(
    g.players.every(
      (p) =>
        !p.role &&
        !talking(g, p.seat) &&
        cameraAllowed(g, p.seat) &&
        canSee(g, 0, p.seat) &&
        !canSee(g, 2, p.seat),
    ),
  )
  assert.ok(cameraAllowed(g, 0) && talking(g, 0))
  act('give', { seat: 3, value: 'doctor' })
  assert.throws(() => act('give', { seat: 2, value: 'doctor' }))
  assert.throws(() => act('next'))
  act('dealRest')
  assert.equal(g.players.filter((p) => p.role === 'doctor').length, 1)
  g.phase = 'DAY'
  assert.throws(() => act('muted', { seat: 2, value: true }, 1))
  act('muted', { seat: 2, value: true })
  assert.ok(!talking(g, 2) && cameraAllowed(g, 2))
  act('hidden', { seat: 2, value: true })
  assert.equal(cameraAllowed(g, 2), false)
  act('streamer', { seat: 3 })
  act('status', { seat: 3, value: 'DEAD' })
  assert.ok(project(g, s, 'broadcast', -1, []).players.find((p) => p.seat === 3)?.mic)
  assert.ok(!canSee(g, 2, 3) && !canSee(g, 0, 3))
  assert.throws(() => act('nominate', { target: 4 }, 3))
  exclude(g, s, 3)
  assert.ok(!cameraAllowed(g, 3) && !talking(g, 3))
})

test('night stays pending until the host resolves it, self-heal quota and no repeat', () => {
  const { s, g, act } = table()
  s.selfHealLimit = 1
  assert.throws(() => act('timer'))
  act('pick', { seat: 1, target: 4 })
  assert.equal(g.pending[1], 4)
  assert.throws(() => act('accept', { target: 3 }, 1), /Ведучий змінив/)
  assert.equal(g.pending[1], 4)
  act('cancel', { target: 4 }, 1)
  act('pick', { target: 0 }, 1)
  act('pick', { target: 0 }, 2)
  assert.deepEqual(project(g, s, 'play', 1, []).actions, { 1: 0, 2: 0 })
  act('confirmTurn')
  act('next')
  act('pick', { target: 8 }, 5)
  act('confirmTurn')
  act('next')
  act('pick', { seat: 1, target: 3 })
  assert.throws(() => act('next'))
  assert.throws(() => act('accept', {}, 2))
  act('accept', { target: 3 }, 1)
  act('confirmTurn')
  assert.equal(g.inspection?.result, 'Шериф')
  act('next')
  act('pick', { target: 1 }, 3)
  act('confirmTurn')
  act('next')
  act('pick', { target: 4 }, 4)
  act('confirmTurn')
  act('next')
  assert.equal(g.phase, 'WAKE')
  act('next')
  assert.ok(g.players.every((p) => p.status === 'ALIVE'))
  assert.equal(project(g, s, 'play', 4, []).history[0].target, 4)
  assert.equal(project(g, s, 'play', 6, []).history.length, 0)
  g.phase = 'DOCTOR'
  g.lastHeal = 5
  assert.throws(() => act('pick', { target: 4 }, 4))
  assert.throws(() => act('pick', { target: 5 }, 4))
  s.selfHealLimit = 0
  act('pick', { target: 4 }, 4)
  g.phase = 'MAFIA'
  s.allowPass = false
  assert.throws(() => act('pick', { target: 0 }, 1))
  g.night = { MAFIA: { 1: 6, 2: 6 } }
  g.phase = 'WAKE'
  assert.equal(g.players[5].status, 'ALIVE')
  act('next')
  assert.equal(g.players[5].status, 'ELIMINATED_NIGHT')
})

test('table restrictions, OBS and personal publication permissions are independent', () => {
  const { g, s, act } = table()
  g.phase = 'DAY'
  act('muteAll', { value: true })
  act('hideAll', { value: true })
  assert.equal(talking(g, 1), false)
  assert.equal(cameraAllowed(g, 1), false)
  assert.deepEqual(project(g, s, 'play', 1, [0, 1]).publishing, { camera: false, mic: false })
  assert.deepEqual(project(g, s, 'play', 1, [0, 1, -1]).publishing, { camera: true, mic: false })
  const obs = project(g, s, 'broadcast', -1, [-1])
  assert.ok(obs.players.every((p) => p.camera && p.mic === (p.seat === 0)))
  assert.throws(() => act('muted', { seat: 1, value: false }, 1))
  act('streamer', { seat: 1 })
  assert.ok(project(g, s, 'play', 1, [-1]).publishing?.mic)
  assert.ok(!project(g, s, 'play', 1, []).publishing?.mic)
  assert.ok(!project(g, s, 'play', 2, [-1]).players[0].mic)
  assert.ok(project(g, s, 'broadcast', -1, [-1]).players[0].mic)
  act('streamer', { seat: 0 })
  assert.ok(!project(g, s, 'host', 0, [-1]).players[0].camera)
  act('status', { seat: 2, value: 'ELIMINATED_VOTE' })
  act('status', { seat: 4, value: 'ELIMINATED_NIGHT' })
  act('muteAll', { value: false })
  act('hideAll', { value: false })
  for (const n of [2, 4]) {
    assert.ok(!cameraAllowed(g, n, true) && !talking(g, n, true))
    assert.ok(g.players[n - 1].muted && g.players[n - 1].hidden)
  }
  assert.ok(talking(g, 1) && cameraAllowed(g, 1))
  assert.throws(() => act('hideAll', { value: true }, 1))
  s.reveal = true
  g.phase = 'GAME_OVER'
  assert.equal(project(g, s, 'broadcast', -1, []).players.filter((p) => p.role).length, 8)
  s.spoilers = true
  assert.equal(project(g, s, 'broadcast', -1, []).players.filter((p) => p.role).length, 8)
  g.phase = 'DEAL'
  assert.ok(!talking(g, 1, true) && !canSee(g, -1, 1) && canSee(g, 0, 1))
  assert.throws(() => act('music', {}, 2))
  assert.equal(s.music, false)
  act('music')
  assert.equal(s.music, true)
})

test('private recovery draft survives seat order and only the host can confirm it', () => {
  const { g, s, act } = table()
  g.phase = 'LOBBY'
  g.restore = { day: 1, assignments: {} }
  for (const p of g.players) {
    p.mediaSeat = p.seat
    delete p.role
  }
  ;[g.players[0].mediaSeat, g.players[2].mediaSeat] = [3, 1]
  assert.throws(() => act('next'))
  assert.throws(() => act('manualDeal'))
  assert.throws(() => act('restoreDay', { value: 3 }, 2))
  act('restoreDay', { value: 4 })
  act('restoreFirst', { seat: 3 })
  act('restoreStatus', { seat: 2, value: 'ELIMINATED_NIGHT' })
  assert.throws(() => act('restoreStart', { value: 'DAY' }))
  for (const p of g.players) act('restoreRole', { seat: p.seat, value: p.seat === 1 ? 'don' : 'civil' })
  assert.equal(project(g, s, 'play', 3, []).restore, undefined)
  assert.equal(project(g, s, 'broadcast', -1, []).restore, undefined)
  assert.equal(project(g, s, 'host', 0, []).restore?.assignments[3].role, 'don')
  assert.equal(project(g, s, 'play', 1, []).players[0].role, undefined)
  act('restoreStart', { value: 'DAY' })
  assert.equal(g.day, 4)
  assert.equal(g.phase, 'DAY')
  assert.equal(g.restore, undefined)
  assert.equal(g.players[0].role, 'don')
  assert.ok(!talking(g, 2) && !cameraAllowed(g, 2))
  act('next')
  assert.equal(g.speaker, 3)
})

test('giving a guest the floor preserves the speaker, timer and nomination rules', () => {
  const { g, s, act } = table()
  g.phase = 'DAY'
  act('next')
  const { speaker, timer, queue } = g
  assert.equal(speaker, 1)
  assert.throws(() => act('openFloor', { value: true }, 2))
  assert.throws(() => act('interject', { seat: 3, value: true }, 2))
  assert.equal(talking(g, 2), false)
  act('interject', { seat: 2, value: true })
  assert.equal(talking(g, 2), true)
  assert.equal(talking(g, speaker), true)
  assert.equal(g.timer, timer)
  assert.equal(g.queue, queue)
  assert.throws(() => act('nominate', { target: 4 }, 2))
  assert.throws(() => act('next'), /Перший/)
  act('interject', { seat: 3, value: true })
  assert.equal(talking(g, 2), false)
  assert.equal(project(g, s, 'play', 3, []).publishing?.mic, true)
  act('nominate', { target: 3 }, speaker)
  act('confirmTurn')
  act('next')
  assert.equal(g.speaker, 2)
  assert.equal(g.interjection, undefined)
  assert.equal(talking(g, 3), false)
  act('muted', { seat: 4, value: true })
  act('status', { seat: 5, value: 'DEAD' })
  assert.throws(() => act('interject', { seat: 4, value: true }))
  assert.throws(() => act('interject', { seat: 5, value: true }))
  act('openFloor', { value: true })
  assert.ok(talking(g, 1) && talking(g, 2) && talking(g, 3))
  assert.ok(!talking(g, 4) && !talking(g, 5))
  act('openFloor', { value: false })
  assert.ok(!talking(g, 1) && talking(g, 2))
  act('openFloor', { value: true })
  g.phase = 'MAFIA'
  assert.ok(!talking(g, 3) && !talking(g, 3, true))
  assert.throws(() => act('interject', { seat: 3, value: true }))
  assert.throws(() => act('openFloor', { value: false }))
})

test('optional post-night free discussion starts a host-controlled 60 seconds', () => {
  const { g, s, act } = table()
  s.speech = 95
  assert.throws(() => act('buzz'))
  s.peaceful = true
  g.intro = true
  g.phase = 'DOCTOR'
  g.meeting = true
  assert.throws(() => act('buzz', {}, 3))
  assert.throws(() => act('buzz'))
  act('next')
  act('buzz')
  assert.equal(g.phase, 'BUZZ')
  assert.equal(g.timer.seconds, 60)
  assert.ok(g.timer.end > Date.now() + 57000 && talking(g, 6))
  assert.throws(() => act('buzz'))
  act('timer', { value: 'reset' })
  assert.deepEqual(g.timer, { seconds: 60, end: 0 })
  act('next')
  assert.equal(g.phase, 'SPEECH')
  assert.equal(g.timer.seconds, 95)
  g.phase = 'DAWN'
  assert.throws(() => act('buzz'))
  act('next')
  act('buzz')
  assert.equal(g.phase, 'BUZZ')
  assert.equal(g.speaker, 0)
})

test('public ballots keep confirmed voters through a tie, revote and removal', () => {
  const { g, s, act } = table()
  g.phase = 'DECIDE'
  s.dayMode = 'HOST_ASSISTED'
  g.nominees = [2, 4]
  act('next')
  act('pick', { seat: 1, target: 2 })
  act('pick', { seat: 3, target: 4 })
  act('pick', { seat: 5, target: 4 })
  act('accept', { target: 2 }, 1)
  act('accept', { target: 4 }, 3)
  for (const n of [2, 4, 6]) {
    act('pick', { seat: n, target: 2 })
    act('accept', { target: 2 }, n)
  }
  assert.ok(closeVote(g, s, g.timer.end))
  assert.equal(g.phase, 'RESULTS')
  assert.ok(g.outcome?.tie)
  act('next')
  assert.equal(g.phase, 'DUEL')
  assert.deepEqual(g.ballots?.[0].votes, { 1: 2, 2: 2, 3: 4, 4: 2, 5: 4, 6: 2, 7: 4, 8: 4 })
  assert.deepEqual(g.ballots?.[0].automatic, [5, 7, 8])
  act('next')
  assert.equal(g.phase, 'DECIDE')
  act('next')
  for (const n of [1, 2, 3, 4, 5]) {
    act('pick', { seat: n, target: 2 })
    act('accept', { target: 2 }, n)
  }
  assert.ok(closeVote(g, s, g.timer.end))
  assert.equal(g.players[1].status, 'ALIVE')
  act('next')
  assert.equal(g.phase, 'FAREWELL')
  assert.equal(g.speaker, 2)
  act('next')
  assert.equal(g.players[1].status, 'ELIMINATED_VOTE')
  assert.deepEqual(g.votes, {})
  const rounds = project(g, s, 'broadcast', -1, []).ballots!
  assert.deepEqual(
    rounds.map((r) => r.revote),
    [false, true],
  )
  assert.deepEqual(rounds[1].votes, { 1: 2, 2: 2, 3: 2, 4: 2, 5: 2, 6: 4, 7: 4, 8: 4 })
  assert.deepEqual(rounds[1].candidates, [2, 4])
  assert.ok(rounds[1].voters.includes(2))
  assert.deepEqual(project(g, s, 'play', 2, []).ballots, rounds)
})

test('an automatic draft is private until approved, with a fixed deck and seat order', () => {
  const { g, act, s } = table()
  g.phase = 'LOBBY'
  s.spoilers = true
  act('next')
  const original = g.players.map((p) => p.role)
  assert.equal(g.draft?.length, 8)
  assert.ok(project(g, s, 'play', 1, []).players.every((p) => !p.role))
  assert.ok(project(g, s, 'broadcast', -1, []).players.every((p) => !p.role))
  assert.ok(project(g, s, 'host', 0, []).players[0].role)
  assert.throws(() => act('swapRoles', { seat: 1, target: 2 }, 1))
  act('swapRoles', { seat: 1, target: 2 })
  assert.equal(g.players[1].role, original[0])
  assert.equal(g.players[1].seat, 2)
  act('reshuffle')
  assert.deepEqual(g.players.map((p) => p.role).sort(), original.sort())
  act('next')
  assert.equal(project(g, s, 'play', 1, []).players[0].role, g.players[0].role)
  assert.throws(() => act('swapRoles', { seat: 1, target: 2 }))
  assert.throws(() => act('role', { seat: 1, value: 'civil' }))
})

test('night and deal restrictions never cut the OBS streamer, and the finale preserves manual mutes until explicitly lifted', () => {
  const { g, s, act } = table()
  act('streamer', { seat: 1 })
  for (const phase of ['DON', 'MAFIA', 'SHERIFF', 'CHECK', 'DEAL'] as const) {
    g.phase = phase
    assert.ok(!talking(g, 1) && !talking(g, 2))
    assert.ok(canSee(g, 0, 2) && cameraAllowed(g, 2))
    assert.ok(project(g, s, 'broadcast', -1, []).players[0].mic)
    assert.ok(project(g, s, 'broadcast', -1, []).players[0].camera)
  }
  g.phase = 'DAY'
  act('status', { seat: 1, value: 'DEAD' })
  act('muted', { seat: 1, value: true })
  act('hidden', { seat: 1, value: true })
  assert.ok(talking(g, 1, true) && cameraAllowed(g, 1, true))
  assert.ok(!talking(g, 1) && !canSee(g, 2, 1))
  act('muteAll', { value: true })
  act('hideAll', { value: true })
  act('winner', { value: 'Нічия' })
  assert.ok(g.players.every((p) => !talking(g, p.seat)))
  assert.ok(project(g, s, 'broadcast', -1, []).obsFinale)
  assert.throws(() => act('discussion', {}, 2))
  act('discussion')
  assert.equal(project(g, s, 'broadcast', -1, []).obsFinale, false)
  assert.equal(project(g, s, 'host', 0, []).obsFinale, false)
  act('muteAll', { value: false })
  for (const p of g.players)
    assert.ok(talking(g, p.seat) && cameraAllowed(g, p.seat) && canSee(g, 2, p.seat))
})

test('speech, defence and timed discussion preserve explicit host mutes', () => {
  const { g, act } = table()
  g.phase = 'DAWN'
  act('muteAll', { value: true })
  assert.throws(() => act('buzz'))
  act('next')
  act('buzz')
  assert.ok(g.players.every((p) => !talking(g, p.seat)))
  act('next')
  assert.ok(!talking(g, 1))
  act('muteAll', { value: false })
  assert.ok(talking(g, 1) && !talking(g, 2))
  act('nominate', { target: 2 }, 1)
  act('confirmTurn')
  act('next')
  assert.ok(talking(g, 2))
  act('muted', { seat: 2, value: true })
  act('nominate', { target: 3 }, 2)
  for (let i = 2; i <= 8; i++) {
    act('confirmTurn')
    act('next')
  }
  assert.equal(g.phase, 'BEFORE_DEFENSE')
  assert.equal(g.speaker, 0)
  act('next')
  assert.equal(g.phase, 'DEFENSE')
  assert.ok(!talking(g, 2))
  act('openFloor', { value: true })
  assert.ok(!talking(g, 2))
  act('muted', { seat: 2, value: false })
  assert.ok(talking(g, 2))
})

test('video reduction is fast and recovers only after stable samples', () => {
  const b = new LinkBudget()
  assert.equal(b.sample(true), 1)
  assert.equal(b.sample(true), 2)
  assert.equal(b.sample(false), 2)
  assert.equal(b.sample(false), 2)
  assert.equal(b.sample(false), 1)
  for (let i = 0; i < 3; i++) b.sample(false)
  assert.equal(b.level, 0)
  assert.equal(b.sample(false, true), 2)
})

test('kicking a guest before confirmation cancels the draft without showing private roles', () => {
  const { g, act, s } = table()
  g.phase = 'LOBBY'
  act('next')
  exclude(g, s, 1)
  assert.equal(g.phase, 'LOBBY')
  assert.equal(g.players.length, 7)
  assert.equal(g.draft, undefined)
  assert.ok(g.players.every((p) => !p.role))
})

test('removing the final suspect does not assign votes to an unrelated guest', () => {
  const { g, act, s } = table()
  g.phase = 'VOTE'
  g.nominees = [4]
  g.timer.end = Date.now() + 5000
  exclude(g, s, 4)
  assert.ok(closeVote(g, s, g.timer.end))
  assert.equal(g.phase, 'RESULTS')
  act('next')
  assert.equal(g.phase, 'NIGHT_START')
  act('next')
  assert.equal(g.phase, 'ESCORT')
  assert.equal(g.players[7].status, 'ALIVE')
})

test('introductions do not record actions, escort starts every active night and host can accept the displayed proposal', () => {
  const { g, s, act } = table()
  g.phase = 'DEAL'
  s.peaceful = false
  act('next')
  assert.equal(g.phase, 'NIGHT_START')
  act('next')
  for (const phase of ['ESCORT', 'DON', 'MAFIA', 'SHERIFF', 'DOCTOR']) {
    assert.equal(g.phase, phase)
    const v = project(g, s, 'host', 0, [])
    assert.ok(v.meeting && v.actors.length)
    assert.deepEqual(v.targets, [])
    assert.equal(v.nextIssue, undefined)
    assert.throws(() => act('pick', { seat: v.actors[0], target: 8 }))
    assert.throws(() => act('buzz'))
    act('next')
  }
  assert.deepEqual(g.night, {})
  assert.equal(g.phase, 'ESCORT')
  assert.equal(g.meeting, false)
  assert.equal(g.nightNumber, 1)
  act('pick', { seat: 5, target: 1 })
  assert.throws(() => act('accept', { seat: 5, target: 3 }))
  assert.throws(() => act('accept', { seat: 5, target: 1 }, 4))
  s.obsNight = false
  assert.deepEqual(project(g, s, 'broadcast', -1, []).pending, {})
  s.obsNight = true
  const v = project(g, s, 'broadcast', -1, [])
  assert.deepEqual(v.pending, { 5: 1 })
  assert.deepEqual(v.actors, [5])
  assert.ok(v.players.every((p) => p.visible && p.camera))
  act('accept', { seat: 5, target: 1 })
  assert.deepEqual(project(g, s, 'broadcast', -1, []).actions, { 5: 1 })
  assert.deepEqual(project(g, s, 'play', 3, []).actions, {})
  act('confirmTurn')
  act('next')
  assert.equal(g.phase, 'MAFIA')
  assert.deepEqual(project(g, s, 'host', 0, []).actors, [2])
  assert.throws(() => act('pick', { target: 0 }, 1), /заблоковано/)
  assert.throws(() => act('pick', { seat: 1, target: 0 }), /заблоковано/)
  act('pick', { target: 0 }, 2)
  act('confirmTurn')
  assert.deepEqual(g.confirmed?.actors, [2])
  act('next')
  assert.equal(g.phase, 'DON')
  act('next')
  assert.equal(g.phase, 'SHERIFF')
})

test('only suspect skips defence, then receives a host-controlled verdict without a fabricated ballot', () => {
  for (const shield of [true, false]) {
    const { g, act } = table()
    g.phase = 'DAY'
    act('next')
    assert.throws(() => act('passNomination', {}, 1))
    act('nominate', { target: 8 }, 1)
    act('confirmTurn')
    act('next')
    assert.throws(() => act('remind', { seat: 2 }, 1))
    act('remind', { seat: 2 })
    assert.ok(g.reminder)
    act('passNomination', {}, 2)
    assert.ok(g.passed)
    for (let i = 2; i <= 8; i++) {
      act('confirmTurn')
      act('next')
    }
    assert.equal(g.phase, 'BEFORE_DEFENSE')
    assert.equal(g.speaker, 0)
    act('next')
    assert.equal(g.phase, 'EXCLUSION')
    assert.ok(!g.reminder && !g.passed && !g.nominated)
    assert.equal(g.speaker, 0)
    assert.throws(() => act('immune', { seat: 8, value: true }, 8))
    act('immune', { seat: 8, value: shield })
    assert.equal(g.phase, 'EXCLUSION')
    assert.equal(g.players[7].status, 'ALIVE')
    assert.throws(() => act('pick', { target: 8 }, 1))
    act('next')
    assert.deepEqual(g.queue, shield ? [] : [8])
    if (!shield) {
      act('next')
      assert.equal(g.phase, 'FAREWELL')
      assert.equal(g.speaker, 8)
      assert.equal(g.players[7].status, 'ALIVE')
      act('next')
    }
    assert.equal(g.players[7].status, shield ? 'ALIVE' : 'ELIMINATED_VOTE')
    assert.equal(g.phase, 'RESULTS')
    assert.ok(g.outcome?.message.includes('№8'))
    act('next')
    assert.equal(g.players[7].immune, undefined)
    assert.equal(g.phase, 'NIGHT_START')
    act('next')
    assert.equal(g.phase, 'ESCORT')
    assert.equal(g.ballots, undefined)
  }
})

test('ballot closes only at its deadline and keeps the ordered automatic result until night', () => {
  const { g, s, act } = table()
  assert.equal(s.voteSeconds, 5)
  s.voteSeconds = 9
  g.phase = 'DECIDE'
  g.nominees = [7, 4]
  assert.throws(() => act('next', {}, 1))
  act('next')
  const end = g.timer.end
  assert.equal(g.timer.seconds, 9)
  assert.equal(closeVote(g, s, end - 1), false)
  assert.throws(() => act('next'), /автоматично/)
  assert.throws(() => act('timer', { value: 'add' }))
  act('pick', { target: 7 }, 3)
  g.timer.end = Date.now() - 1
  assert.throws(() => act('pick', { target: 4 }, 3), /минув/)
  assert.ok(closeVote(g, s))
  assert.equal(closeVote(g, s), false)
  assert.equal(g.phase, 'RESULTS')
  assert.equal(g.ballots?.length, 1)
  assert.deepEqual(g.ballots?.[0].automatic, [1, 2, 4, 5, 6, 7, 8])
  assert.equal(g.ballots?.[0].votes[3], 7)
  assert.equal(g.ballots?.[0].votes[1], 4)
  assert.equal(project(g, s, 'play', 6, []).outcome?.ballot, 0)
  act('muted', { seat: 4, value: true })
  const resultsStep = stepId(g)
  act('next')
  assert.equal(g.phase, 'FAREWELL')
  assert.throws(() => act('next', { step: resultsStep }), /змінився/)
  assert.throws(() => act('nominate', { target: 7 }, 4))
  assert.throws(() => act('immune', { seat: 4, value: true }))
  assert.equal(phaseLabel(g), 'Прощальна промова №4')
  assert.equal(g.timer.seconds, 30)
  act('timer', { value: 'add' })
  act('timer', { value: 'reset' })
  assert.equal(g.timer.seconds, 30)
  assert.ok(!talking(g, 4))
  act('muted', { seat: 4, value: false })
  assert.ok(talking(g, 4) && !talking(g, 7) && cameraAllowed(g, 4))
  assert.ok(project(g, s, 'broadcast', -1, []).resultsHidden)
  act('resultsVisible', { value: true })
  assert.equal(project(g, s, 'broadcast', -1, []).resultsHidden, false)
  assert.equal(g.players[3].status, 'ALIVE')
  act('next')
  assert.equal(g.phase, 'RESULTS')
  assert.equal(g.players[3].status, 'ELIMINATED_VOTE')
  assert.equal(g.outcome?.ballot, 0)
  assert.throws(() => act('next', { step: resultsStep }), /змінився/)
  assert.ok(!talking(g, 4))
  act('next')
  assert.equal(g.phase, 'NIGHT_START')
  assert.equal(g.outcome, undefined)
})

test('leaving during a farewell preserves the departure reason and the remaining speeches', () => {
  const { g, s, act } = table()
  g.phase = 'RESULTS'
  g.queue = [1, 2, 7]
  g.outcome = { message: 'Повторна нічия' }
  act('next')
  assert.equal(g.speaker, 1)
  exclude(g, s, 1, true)
  assert.equal(g.players[0].status, 'LEFT')
  assert.equal(g.speaker, 2)
  act('next')
  assert.equal(g.players[1].status, 'ELIMINATED_VOTE')
  assert.equal(g.speaker, 7)
  assert.equal(g.winner, undefined)
  act('next')
  assert.ok(project(g, s, 'host', 0, []).winning)
  act('next')
  assert.equal(g.winner, 'Перемога міста')
})

test('mafia can agree on a teammate, changes and final notices respect the night audience', () => {
  const { g, s, act } = table()
  g.meeting = false
  const obs = () => project(g, s, 'broadcast', -1, [])
  const guest = (n: number) => project(g, s, 'play', n, [])
  act('pick', { seat: 1, target: 6 })
  act('cancel', { target: 6 }, 1)
  act('pick', { target: 8 }, 1)
  act('pick', { target: 2 }, 1)
  act('pick', { target: 2 }, 2)
  s.obsNight = false
  assert.equal(obs().nightSteps, undefined)
  assert.equal(guest(7).nightSteps, undefined)
  s.obsNight = true
  assert.deepEqual(obs().nightSteps, project(g, s, 'host', 0, []).nightSteps)
  assert.deepEqual(
    obs().nightSteps?.map((x) => x.kind),
    ['propose', 'cancel', 'pick', 'pick', 'pick'],
  )
  act('confirmTurn')
  assert.equal(g.phase, 'MAFIA')
  assert.throws(() => act('pick', { target: 3 }, 1))
  assert.throws(() => act('clear', { seat: 1 }))
  assert.deepEqual(guest(1).targets, [])
  assert.equal(obs().confirmed?.target, 2)
  assert.equal(guest(1).confirmed?.target, 2)
  assert.equal(guest(2).confirmed?.target, 2)
  assert.equal(guest(3).confirmed, undefined)
  s.obsNight = false
  assert.equal(obs().confirmed, undefined)
  g.phase = 'WAKE'
  act('next')
  assert.equal(g.players[1].status, 'ELIMINATED_NIGHT')
})

test('eliminated roles follow independent day and night OBS settings and stay private to players', () => {
  const { g, s } = table()
  g.players[1].status = 'ELIMINATED_VOTE'
  g.players[2].status = 'ELIMINATED_VOTE'
  g.players[3].status = 'DEAD'
  g.history = { 1: [{ night: 1, phase: 'DON', result: 'Шериф', target: 3 }] }
  s.reveal = true
  s.obsNight = true
  s.spoilers = false
  const guest = (n: number) => project(g, s, 'play', n, []).players
  const obs = () => project(g, s, 'broadcast', -1, []).players
  assert.equal(guest(6)[1].role, undefined)
  assert.equal(guest(1)[1].role, 'mafia')
  assert.equal(guest(1)[2].role, 'sheriff')
  assert.equal(guest(1)[3].role, undefined)
  assert.equal(guest(4)[2].role, 'sheriff')
  s.reveal = false
  assert.equal(guest(4)[2].role, undefined)
  assert.equal(obs()[1].role, 'mafia')
  s.obsNight = false
  assert.equal(obs()[1].role, undefined)
  s.obsNight = true
  assert.equal(obs()[0].role, 'don')
  s.spoilers = true
  assert.equal(obs()[1].role, 'mafia')
  g.phase = 'DAY'
  assert.equal(obs()[1].role, 'mafia')
  s.spoilers = false
  assert.equal(obs()[1].role, undefined)
})

test('sequential votes enforce the current nominee, one vote and an absolute deadline', () => {
  const { g, s, act } = table()
  s.sequential = true
  s.candidateSeconds = 3
  g.phase = 'DECIDE'
  g.nominees = [7, 3, 6]
  act('next')
  const guest = () => project(g, s, 'play', 1, [])
  assert.deepEqual(guest().targets, [7])
  const first = g.timer.end
  assert.equal(g.timer.seconds, 3)
  assert.throws(() => act('pick', { target: 3 }, 1))
  act('pick', { target: 7 }, 1)
  assert.deepEqual(guest().targets, [])
  assert.throws(() => act('clear', { seat: 1 }))
  assert.equal(closeVote(g, s, first - 1), false)
  assert.ok(closeVote(g, s, first))
  assert.equal(g.phase, 'VOTE')
  assert.deepEqual(g.voteQueue, [3, 6])
  assert.equal(g.timer.end, first + 3000)
  assert.throws(() => act('pick', { target: 3 }, 1))
  assert.throws(() => act('pick', { target: 7 }, 2))
  act('pick', { target: 3 }, 2)
  assert.ok(closeVote(g, s, first + 6800))
  assert.equal(g.phase, 'RESULTS')
  assert.deepEqual(g.ballots?.[0].votes, { 1: 7, 2: 3, 3: 6, 4: 6, 5: 6, 6: 6, 7: 6, 8: 6 })
  assert.deepEqual(g.ballots?.[0].automatic, [3, 4, 5, 6, 7, 8])
  act('next')
  assert.equal(g.speaker, 6)
  act('next')
  assert.equal(g.players[5].status, 'ELIMINATED_VOTE')
})

test('proposals expire at each window and departing nominees are skipped', () => {
  const { g, s, act } = table()
  s.sequential = true
  s.dayMode = 'HOST_ASSISTED'
  g.phase = 'DECIDE'
  g.nominees = [7, 3, 4, 5]
  act('next')
  act('pick', { seat: 1, target: 7 })
  exclude(g, s, 3, true)
  closeVote(g, s, g.timer.end)
  assert.deepEqual(g.pending, {})
  assert.deepEqual(g.voteQueue, [4, 5])
  assert.throws(() => act('accept', { target: 7 }, 1))
  exclude(g, s, 4, true)
  assert.ok(closeVote(g, s))
  assert.deepEqual(g.voteQueue, [5])
  assert.equal(g.players[3].status, 'LEFT')
  closeVote(g, s, g.timer.end)
  assert.equal(g.ballots?.[0].votes[4], undefined)
  assert.equal(g.ballots?.[0].votes[1], 5)
})

test('a first tie always leads to a duel, repeated ties use the chosen policy and respect immunity', () => {
  for (const tiePolicy of ['none', 'one', 'all'] as const) {
    for (const shield of [false, true]) {
      const { s, g, act } = table()
      s.tiePolicy = tiePolicy
      g.nominees = [7, 4]
      g.phase = 'DECIDE'
      g.players[3].immune = shield
      function tie() {
        act('next')
        for (const n of [1, 2, 3, 4]) act('pick', { target: 7 }, n)
        closeVote(g, s, g.timer.end)
      }
      tie()
      assert.ok(g.outcome?.tie)
      act('next')
      assert.equal(g.phase, 'DUEL')
      act('next')
      tie()
      if (tiePolicy === 'one' && !shield) {
        assert.throws(() => act('next'), /Оберіть/)
        assert.throws(() => act('tieBreak', { target: 7 }, 7))
        assert.throws(() => act('tieBreak', { target: 8 }))
        act('tieBreak', { target: 4 })
        act('tieBreak', { target: 7 })
        assert.equal(project(g, s, 'play', 2, []).outcome?.selected, undefined)
        act('next')
      }
      assert.equal(g.phase, 'RESULTS')
      assert.equal(g.ballots?.length, 2)
      const queue = tiePolicy === 'none' ? [] : tiePolicy === 'all' && !shield ? [7, 4] : [7]
      assert.deepEqual(g.queue, queue)
      if (queue.length) act('next')
      for (const seat of queue) {
        assert.equal(g.phase, 'FAREWELL')
        assert.equal(g.speaker, seat)
        assert.equal(g.players[seat - 1].status, 'ALIVE')
        assert.ok(talking(g, seat))
        act('next')
        assert.equal(g.players[seat - 1].status, 'ELIMINATED_VOTE')
      }
      assert.equal(g.phase, 'RESULTS')
      assert.equal(g.players[6].status, tiePolicy === 'none' ? 'ALIVE' : 'ELIMINATED_VOTE')
      assert.equal(g.players[3].status, tiePolicy === 'all' && !shield ? 'ELIMINATED_VOTE' : 'ALIVE')
    }
  }
})

test('one draft per speaker, changed or withdrawn until the host confirms the current choice', () => {
  const { s, g, act } = table()
  g.phase = 'DAY'
  act('next')
  act('nominate', { target: 2 }, 1)
  act('nominate', { target: 5 }, 1)
  assert.deepEqual(g.nominees, [])
  assert.deepEqual(project(g, s, 'host', 0, []).proposals, [5])
  assert.throws(() => act('passNomination', {}, 1), /Перший/)
  assert.throws(() => act('confirmTurn', { value: 1, target: 2 }), /змінився/)
  assert.throws(() => act('next'), /підтвердьте/)
  assert.throws(() => act('speaker', { seat: 3 }), /підтвердьте/)
  assert.throws(() => act('confirmTurn', {}, 1), /ведучого/)
  act('confirmTurn', { value: 1, target: 5 })
  assert.equal(g.speaker, 1)
  assert.throws(() => act('passNomination', {}, 1))
  for (const user of ['host', 'play', 'broadcast'] as const)
    assert.equal(
      project(g, s, user, user === 'play' ? 3 : user === 'host' ? 0 : -1, []).notice?.target,
      5,
    )
  act('next')
  assert.deepEqual(g.nominees, [5])
  assert.throws(() => act('nominate', { target: 3 }, 1))
  assert.throws(() => act('nominate', { target: 5 }, 2), /уже виставляли/)
  act('nominate', { target: 6 }, 2)
  act('passNomination', {}, 2)
  assert.equal(g.nominated, undefined)
  assert.deepEqual(g.nominees, [5])
  act('nominate', { target: 7 }, 2)
  act('confirmTurn', { value: 2, target: 7 })
  act('speaker', { seat: 4 })
  assert.deepEqual(g.nominees, [5, 7])
  assert.throws(() => act('nominate', { target: 5 }, 4), /уже виставляли/)
  act('confirmTurn')
  act('next')
  assert.deepEqual(g.nominees, [5, 7])
})
test('open discussion retains one choice per participant without disclosing the authors', () => {
  const { s, g, act } = table()
  g.phase = 'DAY'
  act('nominate', { target: 5 }, 1)
  assert.throws(() => act('nominate', { target: 5 }, 2), /уже обрали/)
  act('nominate', { target: 6 }, 2)
  act('passNomination', {}, 1)
  const view = project(g, s, 'play', 3, [])
  assert.deepEqual(view.proposals, [6])
  assert.equal(view.nominated, undefined)
  assert.ok(!('dayPicks' in view))
  act('next')
  assert.deepEqual(g.nominees, [])
  s.mustNominate = false
  act('nominate', { target: 7 }, 1)
  act('passNomination', {}, 1)
  act('confirmTurn')
  act('next')
  assert.equal(g.nominated, 6)
  assert.deepEqual(g.nominees, [])
  act('confirmTurn')
  assert.deepEqual(g.nominees, [6])
})
test('target markers distinguish a proposal from a confirmed move and filter every private visit', () => {
  const { g, s, act } = table()
  g.phase = 'ESCORT'
  g.meeting = false
  g.nightNumber = 2
  s.obsNight = true
  s.spoilers = true
  const marks = (n: number) =>
    project(g, s, n === -1 ? 'broadcast' : n ? 'play' : 'host', n, []).nightMarks
  act('pick', { seat: 5, target: 6 })
  assert.equal(marks(5)[0].state, 'proposal')
  assert.deepEqual(marks(-1), marks(0))
  assert.deepEqual(marks(6), [])
  act('cancel', { target: 6 }, 5)
  assert.deepEqual(marks(0), [])
  act('pick', { target: 7 }, 5)
  assert.equal(marks(5)[0].state, 'choice')
  act('confirmTurn')
  act('next')
  assert.equal(marks(5)[0].state, 'confirmed')
  act('pick', { target: 8 }, 1)
  act('pick', { target: 8 }, 2)
  act('confirmTurn')
  act('next')
  act('pick', { target: 3 }, 1)
  act('confirmTurn')
  act('next')
  act('pick', { target: 1 }, 3)
  act('confirmTurn')
  act('next')
  act('pick', { target: 8 }, 4)
  act('confirmTurn')
  act('next')
  assert.equal(g.phase, 'WAKE')
  assert.deepEqual(marks(0), marks(-1))
  assert.equal(marks(-1).length, 5)
  assert.deepEqual(marks(0).find((x) => x.phase === 'MAFIA')?.actors, [1, 2])
  assert.equal(marks(1).find((x) => x.phase === 'DON')?.result, 'Шериф')
  assert.equal(marks(3)[0].result, 'Мафія')
  assert.deepEqual(
    marks(2).map((x) => x.phase),
    ['MAFIA'],
  )
  for (const p of g.players)
    assert.ok(marks(p.seat).every((x) => x.actors.length === 1 && x.actors[0] === p.seat))
  assert.deepEqual(marks(8), [])
  s.obsNight = false
  assert.deepEqual(marks(-1), [])
  s.obsNight = true
  act('next')
  assert.deepEqual(marks(-1), [])
  assert.deepEqual(marks(0), [])
  assert.equal(marks(4)[0].result, 'Лікування')
  assert.equal(marks(1).filter((x) => x.phase === 'DON').length, 1)
})

test('host-only withdrawal frees the seat for a new nomination from another speaker', () => {
  const { g, s, act } = table()
  g.phase = 'DAY'
  act('nominate', { target: 8 }, 2)
  act('next')
  act('nominate', { target: 3 }, 1)
  act('confirmTurn')
  act('next')
  for (const me of [0, -1, 3]) {
    const view = project(g, s, me < 0 ? 'broadcast' : me ? 'play' : 'host', me, [])
    assert.deepEqual(view.nominatedBy, { 3: 1 })
  }
  assert.throws(() => act('withdrawNomination', { seat: 3, value: true }, 1), /ведучого/)
  assert.throws(() => act('withdrawNomination', { seat: 3 }), /Підтвердьте/)
  act('withdrawNomination', { seat: 3, value: true })
  assert.deepEqual(g.nominees, [])
  assert.equal(g.nominatedBy?.[3], undefined)
  assert.equal(g.nominated, 8)
  act('nominate', { target: 3 }, 2)
  act('confirmTurn')
  assert.equal(g.nominatedBy?.[3], 2)
  act('next')
  act('nominate', { target: 5 }, 3)
  for (let n = 3; n <= 8; n++) {
    act('confirmTurn')
    act('next')
  }
  assert.equal(g.phase, 'BEFORE_DEFENSE')
  act('next')
  assert.equal(g.speaker, 3)
  act('withdrawNomination', { seat: 3, value: true })
  assert.equal(g.phase, 'DEFENSE')
  assert.equal(g.speaker, 5)
  act('next')
  assert.equal(g.phase, 'EXCLUSION')
  act('withdrawNomination', { seat: 5, value: true })
  act('next')
  assert.equal(g.phase, 'NIGHT_START')
  assert.equal(g.nominatedBy, undefined)
  g.phase = 'WAKE'
  act('next')
  act('next')
  act('nominate', { target: 3 }, 2)
  assert.deepEqual(g.dayPicks, [{ target: 3, actor: 2 }])
})
test('a full slate cannot deadlock the first speech, including a ballot with all candidates withdrawn', () => {
  const { g, s, act } = table()
  g.phase = 'DAY'
  for (let n = 1; n <= 8; n++) act('nominate', { target: (n % 8) + 1 }, n)
  act('next')
  assert.equal(project(g, s, 'host', 0, []).nextIssue, undefined)
  for (let n = 1; n <= 8; n++) {
    act('confirmTurn')
    act('next')
  }
  assert.equal(g.phase, 'BEFORE_DEFENSE')
  assert.equal(g.speaker, 0)
  act('next')
  assert.equal(g.phase, 'DEFENSE')
  for (let n = 1; n <= 8; n++) act('withdrawNomination', { seat: n, value: true })
  assert.equal(g.phase, 'DECIDE')
  assert.deepEqual(g.nominees, [])
  g.phase = 'VOTE'
  g.nominees = [1, 2]
  assert.throws(() => act('withdrawNomination', { seat: 1, value: true }))
})
test('broadcast flashes issued cards only with night permission, never the draft or a stale card', () => {
  const { g, s, act } = table()
  g.phase = 'LOBBY'
  s.roles = { don: 1, mafia: 1, sheriff: 1, doctor: 0, escort: 0, maniac: 0 }
  s.spoilers = true
  const obs = () => project(g, s, 'broadcast', -1, [])
  act('manualDeal')
  act('give', { seat: 1, value: 'don' })
  s.obsNight = false
  assert.equal(obs().dealCards, undefined)
  s.obsNight = true
  assert.equal(obs().dealCards?.[0].role, 'don')
  assert.equal(project(g, s, 'play', 2, []).dealCards, undefined)
  act('dealRest')
  act('reshuffle')
  assert.deepEqual(
    obs().dealCards?.map((c) => c.seat),
    [1],
  )
  assert.ok(obs().players.every((p) => !p.role))
  g.dealt![0].at -= 10000
  assert.deepEqual(obs().dealCards, [])
  act('next')
  assert.equal(obs().dealCards?.length, 7)
  s.obsNight = false
  assert.equal(obs().dealCards, undefined)
  assert.deepEqual(obs().actors, [])
})

test('OBS is informative by default, reveals all roles at game over and keeps stats host-controlled', () => {
  const { g, s, act } = table()
  const obs = () => project(g, s, 'broadcast', -1, [])
  assert.equal(s.obsNight, true)
  assert.equal(s.spoilers, false)
  act('pick', { target: 7 }, 1)
  assert.equal(obs().actions[1], 7)
  assert.ok(obs().nightMarks.some((m) => m.target === 7))
  assert.equal(obs().players[0].role, 'don')
  act('obsNight')
  assert.equal(obs().players[0].role, undefined)
  assert.deepEqual(obs().nightMarks, [])
  assert.throws(() => act('obsStats', { value: true }))
  act('status', { seat: 8, value: 'ELIMINATED_VOTE' })
  act('winner', { value: 'Перемога міста' })
  assert.equal(obs().finaleRoles?.[8], 'civil')
  assert.equal(Object.keys(obs().finaleRoles ?? {}).length, 8)
  assert.equal(obs().players.filter((p) => p.role).length, 0)
  assert.ok(!obs().obsStats)
  assert.throws(() => act('obsStats', { value: true }, 2))
  assert.throws(() => act('obsStats', { value: 'true' }))
  assert.throws(() => act('obsStats', { value: true }))
  act('discussion')
  assert.equal(obs().players.filter((p) => p.role).length, 8)
  act('obsStats', { value: true })
  assert.ok(obs().obsStats)
  assert.equal(project(g, s, 'play', 1, []).obsStats, undefined)
  act('obsStats', { value: false })
  assert.equal(obs().obsStats, false)
  exclude(g, s, 8, true)
  exclude(g, s, 3)
  assert.equal(obs().players[7].status, 'ELIMINATED_VOTE')
  assert.equal(obs().players[2].status, 'ALIVE')
})

test('sunrise contains only this night’s actual victims and survives a decisive night', () => {
  const { g, s, act } = table()
  s.obsNight = false
  g.players[5].role = 'maniac'
  g.players[6].status = 'ELIMINATED_NIGHT'
  g.phase = 'WAKE'
  g.night = { MAFIA: { 1: 8, 2: 8 }, MANIAC: { 6: 5 }, DOCTOR: { 4: 8 } }
  const obs = () => project(g, s, 'broadcast', -1, [])
  assert.equal(obs().sunrise, undefined)
  act('next')
  assert.deepEqual(obs().sunrise?.victims, [5])
  assert.deepEqual(project(g, s, 'play', 5, []).sunrise, obs().sunrise)
  const first = g.sunrise
  assert.throws(() => act('buzz'))
  act('next')
  assert.deepEqual(obs().sunrise, first)
  act('buzz')
  assert.ok(obs().buzzAt)
  assert.equal(obs().sunrise, undefined)
  g.phase = 'WAKE'
  g.night = { MAFIA: { 1: 8, 2: 8 }, MANIAC: { 6: 8 }, DOCTOR: { 4: 8 } }
  act('next')
  assert.deepEqual(obs().sunrise?.victims, [])
  g.phase = 'WAKE'
  g.night = { MAFIA: { 1: 6, 2: 6 }, MANIAC: { 6: 4 } }
  act('next')
  assert.equal(g.phase, 'GAME_OVER')
  assert.deepEqual(obs().sunrise?.victims, [6, 4])
  assert.deepEqual(project(g, s, 'play', 6, []).sunrise, obs().sunrise)
})

test('a locked empty speech needs confirmation, and a corrected first nomination can be replaced', () => {
  const { g, s, act } = table()
  g.phase = 'DAY'
  act('next')
  act('nominate', { target: 2 }, 1)
  act('confirmTurn')
  act('withdrawNomination', { seat: 2, value: true })
  assert.ok(!g.notice && !g.turnDone)
  act('nominate', { target: 2 }, 1)
  act('confirmTurn')
  act('next')
  assert.throws(() => act('next'), /підтвердьте/)
  act('confirmTurn', { target: 0, value: 2 })
  assert.equal(g.speaker, 2)
  assert.throws(() => act('nominate', { target: 4 }, 2))
  assert.throws(() => act('confirmTurn'))
  act('next')
  assert.equal(g.speaker, 3)
  assert.deepEqual(g.nominees, [2])
  assert.ok(project(g, s, 'host', 0, []).log.some((e) => e.text.includes('Без виставлення')))
})
test('host journal protects proposals, role assignment and private checks from players and OBS', () => {
  const { g, s, act } = table()
  g.phase = 'DON'
  act('pick', { target: 3 }, 1)
  assert.throws(() => act('confirmTurn', { target: 4 }), /змінився/)
  act('confirmTurn', { target: 3 })
  act('next')
  const view = project(g, s, 'host', 0, [])
  assert.ok(view.log.some((e) => e.text.includes('Перевірка №1 → №3 · Шериф')))
  assert.ok(view.log.some((e) => e.text.includes('Вибір → №3')))
  for (const [user, n] of [
    ['broadcast', -1],
    ['play', 5],
  ] as const) {
    assert.ok(!project(g, s, user, n, []).log.some((e) => e.hostOnly || e.text.includes('№3')))
  }
})
test('portrait cells are unique, fixed to roles and private before reveal', () => {
  const { g, s, act } = table()
  g.phase = 'LOBBY'
  s.roles = { mafia: 1, don: 1, sheriff: 1, doctor: 1, escort: 0, maniac: 0 }
  act('next')
  assert.equal(new Set(g.players.map((p) => p.portrait)).size, 8)
  assert.ok(g.players.every((p) => p.role && studioPortraits[p.role].includes(p.portrait!)))
  assert.ok(project(g, s, 'play', 1, []).players.every((p) => p.portrait === undefined))
  assert.ok(project(g, s, 'broadcast', -1, []).players.every((p) => p.portrait === undefined))
  const card = g.players[0].portrait
  act('swapRoles', { seat: 1, target: 2 })
  assert.equal(g.players[1].portrait, card)
  assert.equal(new Set(Object.values(studioPortraits).flat()).size, 24)
  assert.ok(studioPortraits.doctor.includes(19))
})

test('night checks can target any dealt seat, but attacks, a block and a heal still require living targets', () => {
  const { g, s, act } = table()
  for (const p of g.players.slice(5)) p.status = 'ELIMINATED_VOTE'
  g.players[6].status = 'LEFT'
  g.players[7].status = 'ELIMINATED_NIGHT'
  g.players[1].status = 'ELIMINATED_NIGHT'
  g.meeting = false
  for (const [phase, actor] of [
    ['DOCTOR', 4],
    ['MAFIA', 1],
    ['ESCORT', 5],
  ] as const) {
    g.phase = phase
    assert.throws(() => act('pick', { target: 8 }, actor))
    assert.throws(() => act('pick', { seat: actor, target: 8 }))
  }
  g.phase = 'DON'
  g.nightNumber = 2
  assert.deepEqual(project(g, s, 'host', 0, []).targetsByActor?.[1], [2, 3, 4, 5, 6, 7, 8])
  assert.throws(() => act('pick', { target: 1 }, 1))
  act('pick', { target: 7 }, 1)
  act('confirmTurn')
  act('next')
  assert.equal(g.phase, 'SHERIFF')
  act('pick', { seat: 3, target: 2 })
  act('accept', { seat: 3, target: 2 })
  act('confirmTurn')
  assert.equal(g.inspection?.result, 'Мафія')
  act('next')
  act('pick', { target: 4 }, 4)
  act('confirmTurn')
  act('next')
  act('next')
  assert.equal(project(g, s, 'play', 1, []).nightMarks[0].result, 'Не шериф')
  assert.equal(project(g, s, 'play', 3, []).nightMarks[0].result, 'Мафія')
  for (const [user, n] of [
    ['play', 6],
    ['host', 0],
    ['broadcast', -1],
  ] as const)
    assert.deepEqual(project(g, s, user, n, []).nightMarks, [])
})
test('blocked roles retain their phases without actions, including both turns of a solo Don', () => {
  for (const [role, seat] of [
    ['don', 1],
    ['sheriff', 3],
    ['doctor', 4],
    ['maniac', 6],
  ] as const) {
    const { g, s, act } = table()
    g.players[5].role = 'maniac'
    g.players[1].role = 'civil'
    g.phase = 'ESCORT'
    g.meeting = false
    act('pick', { target: seat }, 5)
    act('confirmTurn')
    const seen = []
    for (let i = 0; i < 10; i++) {
      act('next')
      const host = project(g, s, 'host', 0, [])
      if (host.phase === 'WAKE') break
      assert.ok(!host.actors.includes(seat))
      assert.throws(() => act('pick', { seat, target: 7 }))
      assert.throws(() => act('pick', { target: 7 }, seat))
      if (host.blockedActors.length) {
        seen.push(host.phase)
        assert.deepEqual(host.blockedActors, [seat])
        assert.equal(host.nextIssue, undefined)
        assert.deepEqual(host.targetsByActor, {})
        assert.deepEqual(project(g, s, 'play', seat, []).targets, [])
        assert.deepEqual(project(g, s, 'play', 8, []).blockedActors, [])
        assert.deepEqual(project(g, { ...s, obsNight: false }, 'broadcast', -1, []).blockedActors, [])
        assert.deepEqual(project(g, { ...s, obsNight: true }, 'broadcast', -1, []).blockedActors, [seat])
        assert.throws(() => act('accept', { seat, target: 7 }), /заблоковано/)
        assert.throws(() => act('confirmTurn'), /Немає доступної/)
        assert.equal(g.confirmed, undefined)
      } else if (host.phase !== 'CHECK') {
        for (const n of host.actors) act('pick', { target: 7 }, n)
        act('confirmTurn')
      }
    }
    assert.equal(g.phase, 'WAKE')
    assert.deepEqual(
      seen,
      seat === 1 ? ['MAFIA', 'DON'] : seat === 4 ? ['DOCTOR', 'DOCTOR_CHECK'] : [role.toUpperCase()],
    )
    act('next')
    assert.equal(g.history?.[seat], undefined)
  }
})
test('MVP is private, includes eliminated voters, and resolves a tied vote only among leaders', () => {
  const { g, s, act } = table()
  g.players = g.players.slice(0, 5)
  g.players[1].status = 'ELIMINATED_VOTE'
  const vote = (me: number, target: number, value = 1) => act('mvp', { target, value }, me)
  assert.throws(() => vote(1, 2))
  act('winner', { value: 'Нічия' })
  assert.throws(() => vote(2, 1))
  act('discussion')
  assert.throws(() => act('mvp', { seat: 2 }))
  assert.throws(() => vote(1, 1))
  assert.throws(() => vote(-1, 1))
  vote(2, 1)
  assert.throws(() => vote(2, 3))
  assert.equal(project(g, s, 'play', 2, []).mvpBallot?.voted, 1)
  assert.equal(project(g, s, 'host', 0, []).mvpBallot?.voted, undefined)
  assert.equal(project(g, s, 'broadcast', -1, []).mvpBallot, undefined)
  assert.ok(!('mvpPoll' in project(g, s, 'host', 0, [])))
  for (const n of [0, 1, 3, 4, 5]) vote(n, n > 3 ? 1 : 2)
  assert.deepEqual(g.mvpPoll?.candidates, [1, 2])
  assert.equal(g.mvp, undefined)
  assert.throws(() => vote(3, 2))
  assert.throws(() => vote(3, 4, 2))
  for (const n of [0, 1, 2, 3, 4, 5]) vote(n, n === 2 ? 1 : 2, 2)
  for (const [user, n] of [
    ['play', 1],
    ['host', 0],
    ['broadcast', -1],
  ] as const) {
    const state = project(g, s, user, n, [])
    assert.equal(state.mvp, 2)
    assert.equal(state.mvpResult?.count, 5)
    assert.equal(state.mvpResult?.total, 6)
    assert.equal(state.mvpBallot, undefined)
  }
  assert.throws(() => vote(0, 1, 2))
})
test('a host can finish MVP with a disconnected seat only once everyone present has voted', () => {
  const { g, s, act } = table()
  act('winner', { value: 'Нічия' })
  act('discussion')
  act('mvp', { target: 2, value: 1 }, 1)
  act('mvp', { target: 2, value: 1 })
  const close = { type: 'closeMvp', value: 1 }
  assert.throws(() => apply(g, s, 0, close, [0, 1, 3]))
  assert.throws(() => apply(g, s, 1, close, [0, 1]))
  apply(g, s, 0, close, [0, 1])
  assert.equal(g.mvp, 2)
})

test('doctor checks independently of healing, including eliminated seats, with private results', () => {
  for (const found of [true, false]) {
    const { g, s, act } = table()
    g.players[5].role = 'maniac'
    g.players[5].status = 'ELIMINATED_VOTE'
    g.phase = 'DOCTOR'
    g.meeting = false
    g.night = { MAFIA: { 1: 8, 2: 8 } }
    g.nightNumber = 2
    const doctor = () => project(g, s, 'play', 4, [])
    act('pick', { target: 8 }, 4)
    act('confirmTurn')
    assert.equal(project(g, s, 'host', 0, []).nextNight, 'DOCTOR_CHECK')
    act('next')
    assert.equal(g.phase, 'DOCTOR_CHECK')
    assert.deepEqual(doctor().actions, {})
    assert.ok(doctor().targets.includes(6) && !doctor().targets.includes(4))
    const target = found ? 6 : 7
    act('pick', { target }, 4)
    assert.throws(() => act('next'))
    act('confirmTurn')
    assert.equal(g.phase, 'CHECK')
    assert.equal(doctor().inspection?.result, found ? 'Маніяк' : 'Не маніяк')
    assert.equal(project(g, s, 'play', 3, []).inspection, undefined)
    assert.equal(project(g, { ...s, obsNight: false }, 'broadcast', -1, []).inspection, undefined)
    assert.equal(project(g, { ...s, obsNight: true }, 'broadcast', -1, []).inspection?.target, target)
    assert.deepEqual(
      doctor()
        .nightMarks.map((x) => x.phase)
        .sort(),
      ['DOCTOR', 'DOCTOR_CHECK'],
    )
    act('next')
    assert.equal(g.phase, 'WAKE')
    act('next')
    assert.deepEqual(g.sunrise?.victims, [])
    assert.equal(g.lastHeal, 8)
    assert.equal(doctor().history.length, 2)
    assert.equal(doctor().players[5].role, found ? 'maniac' : undefined)
    assert.deepEqual(project(g, s, 'play', 3, []).nightMarks, [])
  }
})

test('maniac may spare everyone independently of the mafia, including with host assistance', () => {
  const { g, s, act } = table()
  g.players[5].role = 'maniac'
  g.phase = 'MANIAC'
  s.allowPass = false
  const see = (n = 6) => project(g, s, n ? 'play' : 'host', n, [])
  assert.ok(see().targets.includes(0))
  assert.ok(see(0).targetsByActor?.[6].includes(0))
  assert.throws(() => act('next'))
  act('pick', { target: 3 }, 6)
  act('pick', { target: 0 }, 6)
  assert.equal(see().actions[6], 0)
  act('pick', { seat: 6, target: 0 })
  assert.ok(see(0).nextIssue)
  act('accept', { target: 0 }, 6)
  act('confirmTurn', { target: 0 })
  assert.equal(see().confirmed?.target, 0)
  assert.equal(see(1).confirmed, undefined)
  assert.equal(project(g, s, 'broadcast', -1, []).confirmed?.target, 0)
  act('next')
  assert.equal(g.phase, 'WAKE')
  assert.ok(see(0).nightSummary?.some((t) => t.includes('не вбивати')))
  act('next')
  assert.deepEqual(g.sunrise?.victims, [])
  assert.equal(g.phase, 'DAWN')
  assert.equal(g.history?.[6], undefined)
})

test('a surviving maniac wins the final pair even with a Don or mafia, only after all attacks and saves', () => {
  for (const role of ['mafia', 'don', 'civil'] as const) {
    const { g, s, act } = table()
    g.players = g.players.slice(0, 3)
    g.players[0].role = role
    g.players[1].role = 'maniac'
    g.phase = 'WAKE'
    g.night = { MANIAC: { 2: 3 } }
    act('next')
    assert.equal(g.winner, 'Перемога маніяка')
    assert.deepEqual(g.sunrise?.victims, [3])
    for (const [user, me] of [
      ['play', 3],
      ['host', 0],
      ['broadcast', -1],
    ] as const) {
      const v = project(g, s, user, me, [-1, 0, 1, 2, 3])
      assert.equal(v.obsFinale, true)
      assert.ok(v.players[0].camera && v.players[1].mic)
      assert.ok(!v.players[2].visible && !v.players[2].mic && !v.players[2].camera)
      assert.equal(v.mvpBallot, undefined)
    }
    assert.ok(!project(g, s, 'play', 3, [-1]).publishing?.camera)
    assert.throws(() => act('discussion', {}, 2))
    act('discussion')
    assert.ok(cameraAllowed(g, 3) && talking(g, 3) && canSee(g, 1, 3))
    assert.ok(project(g, s, 'play', 3, [-1]).publishing?.mic)
    act('hidden', { seat: 3, value: true })
    assert.throws(() => act('discussion'))
    assert.ok(!cameraAllowed(g, 3))
  }
  const { g, act } = table()
  g.players = g.players.slice(0, 4)
  g.players[1].role = 'maniac'
  g.phase = 'WAKE'
  g.night = { MANIAC: { 2: 3 }, MAFIA: { 1: 4 }, DOCTOR: { 4: 3 } }
  act('next')
  assert.equal(g.phase, 'DAWN')
  assert.equal(g.winner, undefined)
  assert.deepEqual(g.sunrise?.victims, [4])
  g.phase = 'WAKE'
  g.night = { MANIAC: { 2: 3 }, MAFIA: { 1: 2 } }
  act('next')
  assert.equal(g.winner, 'Перемога мафії')
})

test('one Don skips only the duplicate meeting, retaining the collective attack', () => {
  const { g, s, act } = table()
  g.players[1].role = 'civil'
  g.players[4].role = 'civil'
  g.phase = 'NIGHT_START'
  g.intro = true
  g.meeting = false
  s.peaceful = false
  act('next')
  assert.equal(g.phase, 'DON')
  assert.equal(project(g, s, 'host', 0, []).nextNight, 'SHERIFF')
  act('next')
  assert.equal(g.phase, 'SHERIFF')
  act('next')
  assert.equal(g.phase, 'DOCTOR')
  act('next')
  assert.equal(g.phase, 'MAFIA')
  assert.equal(g.meeting, false)
  assert.deepEqual(project(g, s, 'host', 0, []).actors, [1])
})

test('escort and doctor cannot repeat a target on the next night, including host proposals', () => {
  for (const [phase, seat] of [
    ['ESCORT', 5],
    ['DOCTOR', 4],
  ] as const) {
    const { g, s, act } = table()
    s.nightMode = 'AUTO'
    g.nightNumber = 2
    g.phase = 'WAKE'
    g.night = { [phase]: { [seat]: 6 } }
    act('next')
    g.nightNumber = 3
    g.phase = phase
    const options = () => project(g, s, 'play', seat, []).targets
    assert.ok(!options().includes(6))
    assert.ok(!project(g, s, 'host', 0, []).targetsByActor![seat].includes(6))
    assert.throws(() => act('pick', { target: 6 }, seat), /Недоступна/)
    assert.throws(() => act('pick', { seat, target: 6 }), /Недоступна/)
    act('pick', { target: 7 }, seat)
    act('confirmTurn')
    g.phase = 'WAKE'
    act('next')
    g.nightNumber = 4
    g.phase = phase
    assert.ok(options().includes(6))
    assert.ok(!options().includes(7))
  }
})
