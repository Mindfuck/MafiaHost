import Fastify, { type FastifyRequest } from 'fastify'
import fastifyStatic from '@fastify/static'
import { Server, type Socket } from 'socket.io'
import { z } from 'zod'
import { existsSync, readdirSync } from 'node:fs'
import { resolve } from 'node:path'
import { apply, check, exclude, lobby, project } from './game'
import { media } from './media'
import { registerReports } from './reportRoutes'
import { registerUpdates } from './updates'
import {
  blank,
  config,
  localOnly,
  hasTunnel,
  tunnelStatus,
  networkSchema,
  openTunnel,
  portable,
  publicUrl,
  read,
  save,
  secret,
  settingsSchema,
  startLive,
  stop,
} from './config'
import {
  alive,
  claims,
  mediaSeat,
  nights,
  preset,
  reactions,
  type Codec,
  type Game,
  type Settings,
  type User,
} from '../shared/model'

type Snapshot = { game: Game; flags: Pick<Settings, 'compat' | 'effects' | 'spoilers' | 'nightMode'> }
type RecordData = {
  id: string
  settings: Settings
  host: string
  broadcast: string
  tokens: Record<string, number>
  game: Game
  past: Snapshot[]
  future: Snapshot[]
  locked: boolean
}
type Connection = { reportKey?: string; seat: number; user: User; codecs: Codec[]; ticket: string }
type Room = RecordData & {
  lastRefresh?: number
  removing: Set<number>
  clients: Map<Socket, Connection>
  notify: () => void
  error: boolean
}
const app = Fastify({ bodyLimit: 400000 })
const rooms = new Map<string, Room>()
const port = Number(process.env.PORT || 3000),
  www = resolve('client/dist')
const io = new Server(app.server, {
  transports: ['websocket'],
  maxHttpBufferSize: 8192,
  destroyUpgrade: false,
})
const instance = secret()
let shuttingDown = false
function shutdown(code = 0) {
  if (shuttingDown) return
  shuttingDown = true
  io.close()
  stop()
  void app.close()
  setTimeout(() => process.exit(code), 450)
}
process.on('SIGINT', () => shutdown())
process.on('SIGTERM', () => shutdown())
function local(req: FastifyRequest) {
  const h = req.headers
  return (
    ['127.0.0.1', '::1', '::ffff:127.0.0.1'].includes(req.ip) &&
    /^(localhost|127\.0\.0\.1|\[::1\])(:\d+)?$/.test(h.host || '') &&
    !h['cf-connecting-ip'] &&
    !h['x-forwarded-for'] &&
    !h.forwarded &&
    !h['cf-ray'] &&
    (!h.origin || h.origin === 'http://' + h.host)
  )
}
let lk: ReturnType<typeof media>
function persist(r: Room) {
  const { clients, notify, error, removing, lastRefresh, ...state } = r
  save('game-' + r.id, state)
}
function room(id: string, init?: RecordData) {
  check(/^[a-f0-9]{12}$/.test(id), 'Некоректне посилання')
  const existing = rooms.get(id)
  if (existing) return existing
  const stored = init || read<RecordData | null>('game-' + id, null)
  check(stored, 'Кімнату не знайдено')
  stored.settings = { ...preset(), ...stored.settings }
  const r: Room = {
    ...stored,
    clients: new Map(),
    removing: new Set(),
    error: false,
    notify() {
      const members = Array.from(r.clients.values()).filter((x) => x.seat >= 0)
      const codec: Codec = r.settings.compat
        ? 'h264'
        : (['av1', 'vp9'] as Codec[]).find((c) => members.every((m) => m.codecs.includes(c))) || 'h264'
      const online = members.map((m) => m.seat)
      for (const [sock, { seat, user }] of r.clients) {
        const state = project(r.game, r.settings, user, seat, online)
        sock.emit('state', {
          ...state,
          id,
          codec,
          undo: seat === 0 && !!r.past.length,
          redo: seat === 0 && !!r.future.length,
          mediaError: r.error,
          reports: seat >= 0 ? reports.config() : undefined,
          locked: r.locked,
          kicked: seat === 0 ? revokedSeats(r) : undefined,
        })
      }
    },
  }
  rooms.set(id, r)
  return r
}
function revokedSeats(r: Room) {
  const occupied = new Set(Object.values(r.tokens))
  return r.game.players.map((p) => p.seat).filter((n) => !occupied.has(n))
}

const snapshot = (r: Room): Snapshot => ({
  game: r.game,
  flags: {
    nightMode: r.settings.nightMode,
    spoilers: r.settings.spoilers,
    effects: r.settings.effects,
    compat: r.settings.compat,
  },
})
const join = z.object({
  id: z.string(),
  user: z.enum(['host', 'broadcast', 'play']),
  token: z.string().max(100),
  name: z.string().trim().max(24).default(''),
  codecs: z
    .array(z.enum(['av1', 'vp9', 'h264']))
    .max(3)
    .default([]),
})
const command = z.object({
  type: z.string().max(32),
  seat: z.int().min(1).max(15).optional(),
  target: z.int().min(0).max(15).optional(),
  value: z.union([z.int(), z.string().max(60), z.boolean()]).optional(),
})
io.on('connection', (sock) => {
  let current: Room | undefined,
    reactAt = 0,
    allowance = 50,
    windowStart = Date.now()
  sock.on('join', (payload, ack) => {
    if (current || typeof ack !== 'function') return
    try {
      const { id, user, name, codecs, token } = join.parse(payload)
      const r = room(id)
      let seat = -1,
        reconnect = token
      if (user !== 'play') {
        check(token === r[user], 'Потрібне приватне посилання з майстра запуску')
        seat = user === 'host' ? 0 : -1
      } else if (Object.hasOwn(r.tokens, token)) seat = r.tokens[token]
      else {
        check(!token, 'Збережене місце недійсне')
        check(r.game.phase === 'LOBBY', 'Партія вже почалася')
        check(!r.locked, 'Ведучий закрив лобі. Попросіть його відкрити вхід.')
        check(name.length, 'Введіть ім’я')
        check(r.game.players.length < r.settings.seats, 'Стіл заповнений')
        check(
          !r.game.players.some((p) => p.name.toLowerCase() === name.toLowerCase()),
          'Ім’я вже зайняте',
        )
        seat = 1
        while (r.game.players.some((p) => p.seat === seat)) seat++
        let identity = 1
        while (r.game.players.some((p) => (p.mediaSeat ?? p.seat) === identity)) identity++
        check(!r.removing.has(identity), 'Місце звільняється. Спробуйте ще раз за кілька секунд.')
        reconnect = secret()
        r.tokens[reconnect] = seat
        r.game.players.push({ seat, mediaSeat: identity, name, status: 'ALIVE', fouls: 0 })
        r.game.players.sort((a, b) => a.seat - b.seat)
        r.past = []
        r.future = []
        persist(r)
      }
      for (const [old, m] of r.clients) if (m.seat === seat) old.disconnect(true)
      const ticket = secret()
      current = r
      const reportKey = reports.grant(id, seat)
      r.clients.set(sock, { seat, user, codecs, ticket, reportKey })
      lk.tickets.set(ticket, { room: r, seat: mediaSeat(r.game, seat) })
      const { turn, username, password } = config.network
      ack({
        reportKey,
        token: reconnect,
        ticket,
        ice: turn ? { urls: turn, username, credential: password } : undefined,
        obsPath: user === 'host' ? '/broadcast/' + r.id + '#' + r.broadcast : undefined,
        guestUrl: (publicUrl || '') + '/play/' + id,
      })
      r.notify()
    } catch (e) {
      ack({ error: e instanceof z.ZodError ? 'Перевірте дані для входу' : (e as Error).message })
    }
  })
  let lastReport = 0
  sock.on('videoFrames', (frames) => {
    if (!current || current.clients.get(sock)?.user !== 'host' || Date.now() - lastReport < 1000) return
    lastReport = Date.now()
    const result = z
      .array(
        z.object({
          seat: z.int().min(1).max(15),
          sid: z.string().regex(/^TR_[a-zA-Z0-9_-]{1,64}$/),
        }),
      )
      .max(15)
      .safeParse(frames)
    if (!result.success) return
    for (const [client, participant] of current.clients) {
      const frame = result.data.find((f) => f.seat === mediaSeat(current!.game, participant.seat))
      if (frame) client.volatile.emit('videoReceived', frame.sid)
    }
  })
  sock.on('refreshMedia', () => {
    if (!current || !current.clients.has(sock)) return
    const now = Date.now()
    if (now - (current.lastRefresh || 0) < 5000) return
    current.lastRefresh = now
    void lk.sync(current, true)
  })
  sock.on('act', (payload) => {
    if (!current) return
    const r = current,
      me = r.clients.get(sock)?.seat
    if (me === undefined || me < 0) return
    if (Date.now() - windowStart > 5000) {
      allowance = 50
      windowStart = Date.now()
    }
    if (--allowance < 0) return
    try {
      const a = command.parse(payload)
      if (a.type === 'react') {
        check(
          me > 0 &&
            Date.now() - reactAt > 2000 &&
            (reactions.includes(String(a.value)) || claims.includes(String(a.value))) &&
            r.game.phase !== 'DEAL' &&
            !nights.includes(r.game.phase) &&
            r.game.players.some((p) => p.seat === me && alive(p)),
        )
        reactAt = Date.now()
        for (const client of r.clients.keys()) client.emit('reaction', { seat: me, value: a.value })
        return
      }
      if (a.type === 'swap') {
        const { seat, target } = a
        check(
          me === 0 &&
            r.game.phase === 'LOBBY' &&
            seat &&
            target &&
            target !== seat &&
            target <= r.settings.seats,
        )
        const p = r.game.players.find((p) => p.seat === seat)
        check(p)
        const flip = (n: number) => (n === seat ? target : n === target ? seat : n)
        for (const pl of r.game.players) {
          pl.mediaSeat ??= pl.seat
          pl.seat = flip(pl.seat)
        }
        r.game.players.sort((a, b) => a.seat - b.seat)
        for (const [key, n] of Object.entries(r.tokens)) r.tokens[key] = flip(n)
        for (const [client, member] of r.clients) {
          if (member.seat !== seat && member.seat !== target) continue
          member.seat = flip(member.seat)
          reports.revoke(member.reportKey)
          member.reportKey = reports.grant(r.id, member.seat)
          client.emit('reportAccess', member.reportKey)
        }
        if (r.game.streamer) r.game.streamer = flip(r.game.streamer)
        r.past = []
        r.future = []
      } else if (a.type === 'lock') {
        check(me === 0 && r.game.phase === 'LOBBY' && typeof a.value === 'boolean')
        r.locked = a.value
      } else if (a.type === 'remove') {
        const seat = a.seat
        check(me === 0 && seat && Object.values(r.tokens).includes(seat))
        if (r.game.phase === 'LOBBY') {
          if (a.value === true) r.locked = true
          r.past = []
        }
        r.future = []
        const identity = mediaSeat(r.game, seat)
        const g = structuredClone(r.game)
        exclude(g, r.settings, seat)
        r.game = g
        for (const [key, n] of Object.entries(r.tokens)) if (n === seat) delete r.tokens[key]
        for (const [c, m] of r.clients)
          if (m.seat === seat) {
            c.emit('kicked')
            c.disconnect(true)
          }
        // Don't let a late SFU removal disconnect the next occupant.
        r.removing.add(identity)
        void lk.remove(r.id, identity).finally(() => r.removing.delete(identity))
      } else if (a.type === 'undo' || a.type === 'redo') {
        check(me === 0)
        const undo = a.type === 'undo'
        const state = (undo ? r.past : r.future).pop()
        check(state)
        ;(undo ? r.future : r.past).push(snapshot(r))
        r.game = state.game
        Object.assign(r.settings, state.flags)
        for (const n of revokedSeats(r)) exclude(r.game, r.settings, n)
      } else {
        if (a.seat && revokedSeats(r).includes(a.seat)) check(false, 'Цього гравця вже виключено')
        const g = structuredClone(r.game),
          settings = { ...r.settings }
        apply(g, settings, me, a)
        r.past.push(snapshot(r))
        if (r.past.length > 100) r.past.shift()
        r.future = []
        r.game = g
        r.settings = settings
        if (g.phase !== 'LOBBY') r.locked = true
      }
      persist(r)
      r.notify()
      void lk.sync(r)
    } catch (e) {
      sock.emit('warning', e instanceof z.ZodError ? 'Невірна команда' : (e as Error).message)
    }
  })
  sock.on('disconnect', () => {
    if (!current) return
    const m = current.clients.get(sock)
    if (m) {
      reports.revoke(m.reportKey)
      lk.tickets.get(m.ticket)?.close?.()
      lk.tickets.delete(m.ticket)
    }
    current.clients.delete(sock)
    current.notify()
  })
})
function links(r: Room, base: string) {
  return {
    id: r.id,
    play: (publicUrl || base) + '/play/' + r.id,
    host: base + '/host/' + r.id + '#' + r.host,
    broadcast: base + '/broadcast/' + r.id + '#' + r.broadcast,
  }
}
app.addHook('onRequest', async (req, reply) => {
  reply
    .header('Referrer-Policy', 'no-referrer')
    .header('X-Content-Type-Options', 'nosniff')
    .header('X-Frame-Options', 'DENY')
  if (req.url.startsWith('/api/')) {
    reply.header('Cache-Control', 'no-store')
    if (req.method === 'POST' && req.routeOptions.url === '/api/report') return
    if (req.url !== '/api/health' && (!local(req) || req.headers['x-mafia'] !== 'setup'))
      return reply.code(403).send({ error: 'Відкрийте майстер на комп’ютері ведучого через localhost.' })
  }
})
registerUpdates(
  app,
  () => shutdown(42),
  () => io.sockets.sockets.size,
)
const reports = registerReports(app, () => {
  for (const r of rooms.values()) r.notify()
})
app.get('/sounds.json', async () =>
  ['sfx', 'music'].flatMap((folder) => {
    const dir = resolve(www, 'assets', folder)
    return existsSync(dir)
      ? readdirSync(dir)
          .filter((f) => /^[a-zA-Z_]+[.](mp3|ogg)$/i.test(f))
          .map((f) => folder + '/' + f)
      : []
  }),
)
app.get('/', async (_, reply) => reply.redirect('/setup'))
app.get('/api/health', async () => ({ ok: true, instance }))
async function external() {
  if (!publicUrl) return false
  try {
    const res = await fetch(publicUrl + '/api/health', {
      signal: AbortSignal.timeout(4500),
      redirect: 'error',
    })
    return res.ok && ((await res.json()) as { instance: string }).instance === instance
  } catch {
    return false
  }
}
app.get('/api/setup', async (req) => {
  const [live, pub] = await Promise.all([lk.health(), external()])
  const issues: string[] = []
  const settings = { ...config.settings }
  const themes = readdirSync(resolve(www, 'assets/themes')).filter(
    (d) => /^[a-z0-9_-]+$/.test(d) && existsSync(resolve(www, 'assets/themes', d, 'roles.png')),
  )
  if (!themes.includes(settings.theme)) {
    issues.push('Тема недоступна. Обрано Noir.')
    settings.theme = 'noir'
  }
  const id = read('latest', '')
  return {
    live,
    url: publicUrl,
    public: pub,
    local: !publicUrl,
    tunnel: hasTunnel,
    tunnelState: pub ? 'ready' : tunnelStatus(),
    localOnly,
    settings,
    network: config.network,
    reports: reports.config(),
    issues,
    port,
    themes,
    recent: id ? links(room(id), 'http://' + req.headers.host) : undefined,
  }
})
app.post('/api/network', async (req, reply) => {
  if (!hasTunnel && req.body === 'quick') return reply.code(409).send({ error: 'Тунель вимкнено' })
  if (req.body === 'reset') {
    config.network = blank
    config.settings = preset()
  } else if (req.body !== 'quick') {
    const n = networkSchema.safeParse(req.body)
    if (!n.success || !!n.data.domain !== !!n.data.token)
      return reply.code(400).send({ error: 'Перевірте домен без https://, токен та адресу TURN.' })
    config.network = n.data
  }
  save('host-config', config)
  if (hasTunnel) openTunnel(port, req.body === 'quick')
  return { ok: true }
})
app.post('/api/create', async (req, reply) => {
  const parsed = settingsSchema.safeParse(req.body)
  if (!parsed.success) return reply.code(400).send({ error: 'Перевірте склад ролей і параметри гри.' })
  if (!(await lk.health()))
    return reply.code(409).send({ error: 'Дочекайтеся запуску LiveKit у розділі «Система».' })
  if (tunnelStatus() !== 'local' && !(await external()))
    return reply.code(409).send({ error: 'HTTPS ще не готовий. Поверніться до перевірки тунелю.' })
  const settings = parsed.data
  const id = Buffer.from(secret(), 'base64url').subarray(0, 6).toString('hex')
  const r = room(id, {
    id,
    settings,
    host: secret(),
    broadcast: secret(),
    tokens: {},
    game: lobby(settings),
    past: [],
    future: [],
    locked: false,
  })
  config.settings = settings
  save('host-config', config)
  persist(r)
  save('latest', id)
  return links(r, 'http://' + req.headers.host)
})
app.post('/api/stop', async () => {
  setTimeout(() => shutdown(), 150)
  return { ok: true }
})
async function main() {
  const livePort = Number(process.env.LIVEKIT_PORT || 7880)
  if (portable) await startLive(livePort)
  lk = media(
    app.server,
    process.env.LIVEKIT_URL || 'http://127.0.0.1:' + livePort,
    process.env.LIVEKIT_API_KEY || config.key,
    process.env.LIVEKIT_API_SECRET || config.secret,
  )
  await app.register(fastifyStatic, { root: www, redirect: false, index: false })
  app.setNotFoundHandler((req, reply) => {
    if (/^\/(setup|(?:host|play|broadcast)\/[a-f0-9]{12})\/?$/.test(req.url.split('?')[0]))
      return reply.sendFile('index.html')
    return reply.code(404).send({ error: 'Не знайдено' })
  })
  await app.listen({ port, host: process.env.BIND || '127.0.0.1' })
  console.log('MafiaHost http://127.0.0.1:' + port + '/setup')
  if (hasTunnel) openTunnel(port)
}
main().catch((e) => {
  console.error(e)
  stop()
  process.exit(1)
})
