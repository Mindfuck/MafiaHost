import assert from 'node:assert/strict'
import { io } from 'socket.io-client'

const base = process.env.BASE_URL || 'http://127.0.0.1:3000'
const headers = { 'x-mafia': 'setup', 'content-type': 'application/json' }
const { settings } = await (await fetch(base + '/api/setup', { headers })).json()
settings.seats = 4
settings.peaceful = true
settings.roles = { ...settings.roles, mafia: 0, don: 1, sheriff: 1, doctor: 0, escort: 0, maniac: 0 }
const links = await (
  await fetch(base + '/api/create', { headers, method: 'POST', body: JSON.stringify(settings) })
).json()
assert.ok(links.id)
if (links.play.startsWith('http:')) {
  const remote = await fetch(base + '/api/host-access', {
    headers,
    method: 'POST',
    body: JSON.stringify({ id: links.id, action: 'invite' }),
  })
  assert.equal(remote.status, 409)
  assert.match((await remote.json()).error, /HTTPS/)
}
const sockets = []
function event(socket, name, accept = () => true) {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('Timeout waiting for ' + name)), 10000)
    function receive(value) {
      if (!accept(value)) return
      socket.off(name, receive)
      clearTimeout(timer)
      resolve(value)
    }
    socket.on(name, receive)
  })
}
async function join(name, token = '', user = 'play') {
  const socket = io(base, { transports: ['websocket'], forceNew: true, reconnection: false })
  sockets.push(socket)
  const reply = await socket.timeout(10000).emitWithAck('join', { user, id: links.id, name, token })
  if (reply.error) socket.disconnect()
  return { socket, ...reply }
}
try {
  const { socket: host } = await join('', new URL(links.host).hash.slice(1), 'host')
  const act = (payload, accept) => {
    const result = event(host, 'state', accept)
    host.emit('act', payload)
    return result
  }
  const reaction = async (socket, pattern) => {
    const warning = event(socket, 'warning')
    socket.emit('act', { type: 'react', value: '👎' })
    assert.match(await warning, pattern)
  }
  const first = await join('Аліса')
  await reaction(first.socket, /живі гравці вдень/)
  const second = await join('Олег')
  assert.ok(first.token && second.token)
  for (const payload of [
    { type: 'obsBar', value: 'small' },
    { type: 'cardLayout', value: 'standard' },
    { type: 'rotateGuests', value: true },
    { type: 'obsHeight', value: 2160 },
    { type: 'theme', value: 'halloween' },
    { type: 'lock', value: true },
    { type: 'remove', seat: 1 },
    { type: 'leave', seat: 1, value: 'LOBBY' },
    { type: 'leave', value: 'SPEECH' },
  ]) {
    const warning = event(second.socket, 'warning')
    second.socket.emit('act', payload)
    assert.ok(await warning)
  }
  await act({ type: 'lock', value: true }, (v) => v.locked)
  assert.match((await join('Пізній гість')).error, /закрив лобі/)
  second.socket.disconnect()
  const back = await join('', second.token)
  assert.equal(back.token, second.token)
  const kicked = event(first.socket, 'kicked')
  const gone = event(first.socket, 'disconnect')
  await act({ type: 'remove', seat: 1 }, (v) => v.locked && v.players.length === 2)
  await kicked
  await gone
  assert.match((await join('', first.token)).error, /недійсне/)
  assert.match((await join('Інший')).error, /закрив лобі/)
  await act({ type: 'lock', value: false }, (v) => !v.locked)
  let replacement
  for (let i = 0; i < 15; i++) {
    replacement = await join('Інший')
    if (!replacement.error) break
    assert.match(replacement.error, /звільняється/)
    await new Promise((resolve) => setTimeout(resolve, 350))
  }
  assert.ok(replacement.token)
  assert.notEqual(replacement.token, first.token)
  await join('Чарлі')
  await join('Дана')
  const swapped = await act({ type: 'swap', seat: 1, target: 2 }, (v) =>
    v.players.some((p) => p.seat === 1 && p.name === 'Олег'),
  )
  assert.equal(swapped.players.at(-1).seat, 0)
  assert.equal(swapped.players[0].mediaSeat, 2)
  await act({ type: 'swap', seat: 1, target: 2 }, (v) =>
    v.players.some((p) => p.seat === 2 && p.name === 'Олег'),
  )
  const dealt = await act({ type: 'next' }, (v) => v.phase === 'DEAL')
  assert.ok(dealt.locked)
  const refused = event(host, 'warning')
  host.emit('act', { type: 'lock', value: false })
  assert.ok(await refused)
  await reaction(back.socket, /живі гравці вдень/)
  await act({ type: 'next' }, (v) => v.phase === 'NIGHT_START' && !v.meeting)
  await act({ type: 'next' }, (v) => v.phase === 'DON')
  await reaction(back.socket, /живі гравці вдень/)
  await act({ type: 'next' }, (v) => v.phase === 'MAFIA' && v.meeting)
  await act({ type: 'next' }, (v) => v.phase === 'SHERIFF' && v.meeting)
  await act({ type: 'next' }, (v) => v.phase === 'DAY')
  const down = event(host, 'reaction')
  back.socket.emit('act', { type: 'react', value: '👎', targets: [1, 4] })
  assert.deepEqual(await down, { seat: 2, value: '👎', targets: [1, 4] })
  await reaction(back.socket, /Дочекайтесь завершення попередньої реакції/)
  await act(
    { type: 'status', seat: 2, value: 'ELIMINATED_NIGHT' },
    (v) => v.players[1].status === 'ELIMINATED_NIGHT',
  )
  await reaction(back.socket, /живі гравці вдень/)
  await act({ type: 'status', seat: 2, value: 'ALIVE' }, (v) => v.players[1].status === 'ALIVE')
  await act({ type: 'next' }, (v) => v.phase === 'SPEECH')
  const out = event(back.socket, 'kicked')
  const after = await act({ type: 'remove', seat: 2 }, (v) => v.kicked?.includes(2))
  await out
  assert.equal(after.players.length, 5)
  assert.equal(after.players.find((p) => p.seat === 2).status, 'ELIMINATED_DISCONNECT')
  assert.equal(after.players.find((p) => p.seat === 2).online, false)
  assert.match((await join('Пізній гість')).error, /вже почалася/)
  await act({ type: 'undo' }, (v) => v.redo && v.kicked?.includes(2))
  assert.match((await join('', second.token)).error, /недійсне/)
  console.log(
    'Host-only moderation, lobby lock/reopen, reconnect, eviction, seat reuse and post-deal undo OK',
  )
} finally {
  for (const s of sockets) s.disconnect()
}
