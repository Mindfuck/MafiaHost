import test from 'node:test'
import assert from 'node:assert/strict'
import { apply, exclude, lobby, project, winners } from '../server/game'
import { canSee, preset, talking, type Action, type Role } from '../shared/model'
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
  apply(g, s, 0, { type: 'next' })
  assert.equal(g.phase, 'DAY')
})
test('night subscriptions and per-socket private state do not reveal checks', () => {
  const { g, s, act } = table()
  assert.ok(canSee(g, 1, 2) && canSee(g, 3, 0) && canSee(g, 0, 3))
  assert.ok(!canSee(g, 3, 1) && !canSee(g, 2, 3))
  act('pick', { target: 5 }, 1)
  assert.deepEqual(project(g, s, 'play', 3, []).actions, {})
  assert.deepEqual(project(g, s, 'broadcast', -1, []).actors, [])
  assert.equal(project(g, s, 'play', 3, []).players.filter((x) => x.role).length, 1)
  assert.equal(project(g, s, 'broadcast', -1, []).players.filter((x) => x.role).length, 0)
  s.spoilers = true
  assert.equal(project(g, s, 'broadcast', -1, []).players.filter((x) => x.role).length, 8)
  assert.throws(() => act('role', { seat: 1, value: 'civil' }, 3))
  assert.throws(() => act('pick', { target: 1 }, 1))
  act('next')
  act('pick', { target: 3 }, 1)
  act('next')
  act('pick', { target: 2 }, 3)
  act('next')
  act('pick', { target: 5 }, 4)
  act('next')
  act('pick', { target: 1 }, 5)
  act('next')
  assert.equal(g.phase, 'DAWN')
  assert.equal(g.players[4].status, 'ALIVE')
  assert.match(g.intel[3][0], /мафія/)
  assert.equal(g.intel[1], undefined)
  assert.deepEqual(project(g, s, 'play', 6, []).intel, [])
})
test('assisted votes, manual corrections, tie and re-vote', () => {
  const { g, s, act } = table()
  g.phase = 'VOTE'
  s.dayMode = 'HOST_ASSISTED'
  act('pick', { seat: 3, target: 2 })
  assert.throws(() => act('pick', { target: 1 }, 3))
  assert.throws(() => act('accept', {}, 4))
  act('cancel', {}, 3)
  assert.deepEqual(g.votes, {})
  act('pick', { seat: 3, target: 2 })
  act('accept', {}, 3)
  s.dayMode = 'HOST_MANUAL'
  act('pick', { seat: 1, target: 3 })
  assert.deepEqual(winners(g.votes).sort(), [2, 3])
  act('next')
  assert.equal(g.phase, 'DUEL')
  act('next')
  assert.deepEqual(g.votes, {})
  assert.throws(() => act('pick', { seat: 1, target: 4 }))
  act('pick', { seat: 1, target: 2 })
  act('next')
  assert.equal(g.players[1].status, 'ELIMINATED_VOTE')
})
test('speech, fouls, disconnect, resurrection and game over', () => {
  const { s, g, act } = table()
  g.phase = 'DAY'
  act('next')
  assert.ok(talking(g, 1) && !talking(g, 2))
  act('next')
  assert.ok(!talking(g, 1) && talking(g, 2))
  act('fouls', { value: 4, seat: 2 })
  assert.ok(!talking(g, 2))
  act('status', { seat: 2, value: 'ALIVE' })
  assert.ok(talking(g, 2))
  act('status', { seat: 2, value: 'ELIMINATED_DISCONNECT' })
  g.phase = 'VOTE'
  s.dayMode = 'AUTO'
  act('pick', { target: 1 }, 6)
  act('next')
  assert.equal(g.winner, 'Перемога міста')
  act('mvp', { seat: 3 })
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
