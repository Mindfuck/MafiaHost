// Isolated launcher state. No user game or public tunnel is involved.
import { io } from 'socket.io-client'
import assert from 'node:assert/strict'
import { spawn, execFileSync } from 'node:child_process'
import { mkdtempSync, readFileSync, writeFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { once } from 'node:events'
import { setTimeout as wait } from 'node:timers/promises'
const data = mkdtempSync(join(tmpdir(), 'mafia-restore-'))
const env = {
  ...process.env,
  DATA_DIR: data,
  LOCAL_ONLY: '1',
  MAFIA_PORTABLE: '1',
  PORT: '3465',
  LIVEKIT_PORT: '7998',
}
const base = 'http://127.0.0.1:' + env.PORT
const headers = { 'x-mafia': 'setup', 'content-type': 'application/json' }
const api = async (path, body) => {
  const res = await fetch(base + '/api/' + path, {
    headers,
    method: body ? 'POST' : 'GET',
    body: JSON.stringify(body),
  })
  assert.ok(res.ok)
  return res.json()
}
let server
const sockets = []
async function until(fn) {
  for (let n = 0; n < 160; n++) {
    if (
      await Promise.resolve()
        .then(fn)
        .catch(() => false)
    )
      return
    await wait(250)
  }
  throw Error('Timed out waiting for ' + fn.toString().slice(0, 110))
}
async function boot() {
  server = spawn(process.execPath, ['dist/server.mjs'], { env, stdio: 'ignore' })
  await until(async () => server.exitCode === null && (await api('setup')).live)
}
async function end() {
  for (const socket of sockets) socket.disconnect()
  if (server?.exitCode === null) {
    const exit = once(server, 'exit')
    server.kill('SIGTERM')
    await exit
  }
}
let links
async function connect(user, token = '', name = '', rescue = '') {
  const sock = io(base, { transports: ['websocket'], reconnection: false, forceNew: true })
  const client = { sock }
  sockets.push(sock)
  sock.on('state', (s) => (client.state = s))
  const result = await sock
    .timeout(10000)
    .emitWithAck('join', { user, token, name, id: links.id, rescue })
  if (result.error) {
    sock.disconnect()
    return { error: result.error }
  }
  await until(() => client.state)
  return {
    ...result,
    get state() {
      return client.state
    },
    sock,
  }
}
const host = () => connect('host', new URL(links.host).hash.slice(1))
try {
  await boot()
  if (process.platform === 'linux') {
    const child = () =>
      execFileSync('ps', ['-o', 'pid=', '--ppid', String(server.pid)], { encoding: 'utf8' }).trim()
    const live = Number(child())
    assert.ok(live > 1 && readFileSync('/proc/' + live + '/comm', 'utf8').startsWith('livekit-server'))
    process.kill(live, 'SIGKILL')
    await until(async () => Number(child()) > 0 && Number(child()) !== live && (await api('setup')).live)
    console.log('Media service recovered after forced termination')
  }
  const { settings } = await api('setup')
  links = await api('create', { ...settings, restore: true })
  let h = await host()
  const a = await connect('play', '', 'Лада')
  const b = await connect('play', '', 'Софія')
  await connect('play', '', 'Іван')
  const act = (type, extra) => h.sock.emit('act', { type, ...extra })
  act('restoreDay', { value: 5 })
  for (const [i, value] of ['don', 'civil', 'doctor'].entries())
    act('restoreRole', { seat: i + 1, value })
  act('restoreStatus', { seat: 3, value: 'ELIMINATED_VOTE' })
  act('restoreStart', { value: 'DAY' })
  act('next')
  await until(() => h.state.phase === 'SPEECH')
  assert.equal(h.state.day, 5)
  const former = b.token
  await end()
  // An interrupted disk write must not lock the wizard out of every room.
  const file = join(data, 'game-' + links.id + '.json')
  assert.equal(readFileSync(file, 'utf8'), readFileSync(file + '.backup', 'utf8'))
  writeFileSync(file, '{')
  await boot()
  const setup = await api('setup')
  assert.equal(setup.recent.id, links.id)
  h = await host()
  assert.equal(h.state.phase, 'SPEECH')
  assert.equal(h.state.timer.end, 0)
  assert.equal(h.state.day, 5)
  assert.equal(h.state.speaker, 1)
  assert.equal(h.state.players[2].status, 'ELIMINATED_VOTE')
  assert.equal((await connect('play', a.token)).state.players[0].role, 'don')
  const invitation = await h.sock.timeout(4500).emitWithAck('inviteSeat', 2)
  const rescue = new URLSearchParams(new URL(invitation, base).hash.slice(1)).get('return')
  assert.ok(rescue)
  const back = await connect('play', '', '', rescue)
  assert.equal(back.state.me, 2)
  assert.ok((await connect('play', former)).error)
  assert.ok((await connect('play', '', '', rescue)).error)
  assert.equal((await back.sock.timeout(7000).emitWithAck('diagnose')).live, true)
  console.log('Restored checkpoint, room keys and paused turn. Single-use offline seat transfer OK')
  const obs = await connect('broadcast', new URL(links.broadcast).hash.slice(1))
  const denied = once(h.sock, 'warning')
  act('newGame', { value: true })
  await denied
  act('winner', { value: 'Нічия' })
  await until(() => h.state.phase === 'GAME_OVER')
  const forbidden = once(back.sock, 'warning')
  back.sock.emit('act', { type: 'newGame', value: true })
  await forbidden
  assert.equal(h.state.phase, 'GAME_OVER')
  const stale = await h.sock.timeout(4500).emitWithAck('inviteSeat', 3)
  const expired = new URLSearchParams(new URL(stale, base).hash.slice(1)).get('return')
  assert.ok(expired)
  const fresh = once(back.sock, 'freshLobby')
  act('newGame', { value: true })
  await fresh
  await until(
    () =>
      back.sock.connected &&
      back.state.phase === 'LOBBY' &&
      h.state.phase === 'LOBBY' &&
      obs.state.phase === 'LOBBY',
  )
  assert.equal(h.state.undo, false)
  assert.equal(h.state.redo, false)
  assert.equal(h.state.locked, false)
  assert.deepEqual(
    h.state.players.map((p) => p.seat),
    [1, 2, 3, 0],
  )
  assert.equal(readFileSync(file, 'utf8'), readFileSync(file + '.backup', 'utf8'))
  const clean = JSON.parse(readFileSync(file, 'utf8'))
  for (const field of ['log', 'nominees']) assert.deepEqual(clean.game[field], [])
  for (const field of ['past', 'future']) assert.deepEqual(clean[field], [])
  assert.equal(clean.tokens[back.token], 2)
  assert.ok(clean.game.players.every((p) => !p.role && p.status === 'ALIVE' && !p.fouls))
  assert.ok((await connect('play', '', '', expired)).error)
  await end()
  await boot()
  h = await host()
  assert.equal(h.state.phase, 'LOBBY')
  assert.equal(h.state.day, 1)
  assert.equal((await connect('play', back.token)).state.me, 2)
  assert.equal((await connect('play', a.token)).state.me, 1)
  assert.equal((await connect('play', '', 'Новий')).state.me, 4)
  console.log('Clean replay retains seats, host and OBS, expires invitations and survives a restart')
  assert.equal(settings.voteSeconds, 5)
  assert.equal(settings.music, false)
  links = await api('create', { ...settings, restore: true, mustNominate: false })
  h = await host()
  for (const [i, value] of ['don', 'civil', 'civil', 'civil'].entries()) {
    await connect('play', '', 'Гість ' + (i + 1))
    act('restoreRole', { seat: i + 1, value })
  }
  act('restoreStart', { value: 'DAY' })
  act('next')
  for (let i = 1; i <= 4; i++) {
    if (i === 1 || i === 3) act('nominate', { target: i === 1 ? 3 : 2 })
    act('confirmTurn')
    act('next')
  }
  act('next') // enter the first defence from the full table
  act('next')
  act('next')
  await until(() => h.state.phase === 'DECIDE')
  act('next')
  act('pick', { seat: 1, target: 3 })
  await until(() => h.state.phase === 'VOTE' && h.state.votes[1] === 3)
  assert.equal(h.state.undo, false)
  const deadline = h.state.timer.end
  await end()
  await wait(Math.max(0, deadline - Date.now() + 25))
  await boot()
  h = await host()
  assert.equal(h.state.phase, 'RESULTS')
  assert.deepEqual(h.state.ballots[0].automatic, [2, 3, 4])
  assert.equal(h.state.players[1].status, 'ALIVE')
  act('undo')
  await until(() => h.state.phase === 'DECIDE')
  act('redo')
  await until(() => h.state.phase === 'RESULTS')
  assert.equal(h.state.ballots.length, 1)
  act('next')
  await until(() => h.state.phase === 'FAREWELL')
  await end()
  await boot()
  h = await host()
  assert.equal(h.state.phase, 'FAREWELL')
  assert.equal(h.state.speaker, 2)
  assert.equal(h.state.players[1].status, 'ALIVE')
  act('next')
  await until(() => h.state.phase === 'RESULTS')
  assert.equal(h.state.players[1].status, 'ELIMINATED_VOTE')
  act('next')
  await until(() => h.state.phase === 'NIGHT_START')
  act('next')
  await until(() => h.state.phase === 'MAFIA')
  console.log('Interrupted ballot counted once, undo and redo retain the outcome')
} finally {
  await end()
  rmSync(data, { recursive: true, force: true })
}
