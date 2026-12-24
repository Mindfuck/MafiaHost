import Fastify from 'fastify'
import type { IncomingHttpHeaders } from 'node:http'
import fastifyStatic from '@fastify/static'
import { Server, type Socket } from 'socket.io'
import { z } from 'zod'
import { existsSync, readdirSync } from 'node:fs'
import { resolve } from 'node:path'
import { apply, check, closeVote, exclude, lobby, project } from './game'
import { media } from './media'
import { registerUpdates } from './updates'
import {
  blank,
  data,
  config,
  localOnly,
  mediaPorts,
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
  claims,
  canWithdraw,
  mediaSeat,
  preset,
  matchFormat,
  voteDuration,
  reactions,
  canReact,
  nights,
  reactionDuration,
  reactionWait,
  fullHD,
  opinions,
  type CameraStyle,
  type Codec,
  type Game,
  type Settings,
  type User,
} from '../shared/model'

type Snapshot = {
  game: Game
  flags: Pick<
    Settings,
    'compat' | 'effects' | 'obsNight' | 'spoilers' | 'nightMode' | 'music' | 'preset'
  >
}
function removedByStep(g: Game, state?: Snapshot) {
  if (!state || g.day !== state.game.day) return []
  return g.nominees.filter(
    (seat) =>
      canWithdraw(g, seat) &&
      !state.game.nominees.includes(seat) &&
      ['SPEECH', 'BEFORE_DEFENSE', 'DEFENSE', 'DECIDE', 'DAY', 'EXCLUSION'].includes(state.game.phase),
  )
}
type RecordData = {
  id: string
  settings: Settings
  host: string
  guestKey?: string
  delegation?: { token: string; claimed: boolean }
  broadcast: string
  tokens: Record<string, number>
  game: Game
  past: Snapshot[]
  future: Snapshot[]
  locked: boolean
  savedAt?: number
  resetAt?: number
}
type Connection = { seat: number; user: User; codecs: Codec[]; ticket: string }
type Room = RecordData & {
  saveError?: boolean
  broadcasting: () => boolean
  invites: Map<number, { token: string; until: number }>
  reactionTimes: Map<number, number>
  frames: Record<number, CameraStyle>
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
  for (const r of rooms.values()) if (r.saveError || (r.game.timer.end && r.clients.size)) persist(r)
  io.close()
  stop()
  void app.close()
  setTimeout(() => process.exit(code), 450)
}
process.on('SIGINT', () => shutdown())
process.on('SIGTERM', () => shutdown())
function local(ip: string, h: IncomingHttpHeaders) {
  return (
    ['127.0.0.1', '::1', '::ffff:127.0.0.1'].includes(ip) &&
    /^(localhost|127\.0\.0\.1|\[::1\])(:\d+)?$/.test(h.host || '') &&
    !h['cf-connecting-ip'] &&
    !h['x-forwarded-for'] &&
    !h.forwarded &&
    !h['cf-ray'] &&
    (!h.origin || h.origin === 'http://' + h.host)
  )
}
let lk: ReturnType<typeof media>
type Saved = { id: string; at: number; phase: Game['phase']; day: number; count: number }
const catalog = new Map<string, Saved>()
function remember(r: RecordData) {
  catalog.set(r.id, {
    id: r.id,
    at: r.savedAt || 0,
    phase: r.game.phase,
    day: r.game.day,
    count: r.game.players.length,
  })
}
for (const name of new Set(
  readdirSync(data)
    .filter((n) => /^game-[0-9a-f]{12}[.]json([.]backup)?$/.test(n))
    .map((n) => n.slice(0, 17)),
)) {
  try {
    const stored = read<RecordData | null>(name, null)
    if (stored && 'game-' + stored.id === name) remember(stored)
  } catch {
    console.error('Skipped unreadable game checkpoint')
  }
}
function persist(r: Room) {
  const {
    clients,
    notify,
    error,
    removing,
    lastRefresh,
    reactionTimes,
    invites,
    broadcasting,
    frames,
    saveError,
    ...state
  } = r
  state.savedAt = Date.now()
  try {
    save('game-' + r.id, state)
    r.savedAt = state.savedAt
    r.saveError = false
    remember(state)
  } catch {
    r.saveError = true
    console.error('Cannot save game. Check storage and permissions.')
  }
}
// Limit lost clock time on power failure without writing during idle lobbies.
setInterval(() => {
  const now = Date.now()
  for (const r of rooms.values()) {
    if (!r.clients.size) continue
    const ticking = r.game.timer.end > (r.savedAt || 0)
    if (!r.saveError && (!ticking || now - (r.savedAt || 0) < 5000)) continue
    const failed = !!r.saveError
    persist(r)
    if (failed !== r.saveError) r.notify()
  }
}, 5000).unref()
// These timers are transient. Only the absolute deadline is persisted.
// Every command rechecks the deadline in case the process was asleep.
const ballotTimers = new WeakMap<Room, { end: number; handle: NodeJS.Timeout }>()
function watchVote(r: Room) {
  const old = ballotTimers.get(r)
  const end = r.game.phase === 'VOTE' ? r.game.timer.end : 0
  if (old && (old.end !== end || end <= Date.now())) {
    clearTimeout(old.handle)
    ballotTimers.delete(r)
  }
  if (!end || ballotTimers.has(r)) return false
  if (closeVote(r.game, r.settings)) {
    persist(r)
    r.notify()
    void lk.sync(r)
    if (r.game.phase === 'VOTE') watchVote(r)
    return true
  }
  const handle = setTimeout(
    () => {
      ballotTimers.delete(r)
      watchVote(r)
    },
    Math.max(1, end - Date.now()),
  ).unref()
  ballotTimers.set(r, { end, handle })
  return false
}
function room(id: string, init?: RecordData) {
  check(/^[a-f0-9]{12}$/.test(id), 'Некоректне посилання')
  const existing = rooms.get(id)
  if (existing) return existing
  const stored = init || read<RecordData | null>('game-' + id, null)
  check(stored, 'Кімнату не знайдено')
  stored.settings = {
    ...preset(),
    ...stored.settings,
    obsNight: stored.settings.obsNight ?? stored.settings.spoilers ?? false,
  }
  if (stored.settings.nightMode === 'HOST_MANUAL') stored.settings.nightMode = 'HOST_ASSISTED'
  stored.settings = matchFormat(stored.settings)
  let persistLegacyVote = false
  if (!init && stored.game.phase === 'VOTE') {
    if (!stored.game.timer.end || stored.game.timer.seconds !== voteDuration(stored.settings)) {
      stored.game.timer = {
        end: Date.now() + voteDuration(stored.settings) * 1000,
        seconds: voteDuration(stored.settings),
      }
      persistLegacyVote = true
    }
  } else if (!init && stored.game.timer.end) {
    const timer = stored.game.timer
    timer.seconds = Math.max(0, Math.ceil((timer.end - (stored.savedAt || Date.now())) / 1000))
    timer.end = 0
  }
  const r: Room = {
    ...stored,
    clients: new Map(),
    invites: new Map(),
    frames: {},
    reactionTimes: new Map(),
    broadcasting: () => Array.from(r.clients.values()).some((c) => c.user === 'broadcast'),
    removing: new Set(),
    error: false,
    notify() {
      const members = Array.from(r.clients.values())
      // SVC uses a fixed resolution ladder. The full HD profiles require
      // independently sized 480p, 720p and 1080p simulcast encodings.
      const codec: Codec =
        r.settings.compat || fullHD(r.settings.quality)
          ? 'h264'
          : (['av1', 'vp9'] as Codec[]).find((c) => members.every((m) => m.codecs.includes(c))) || 'h264'
      const online = Array.from(r.clients.values(), (m) => m.seat)
      for (const [sock, { seat, user }] of r.clients) {
        const state = project(r.game, r.settings, user, seat, online)
        sock.emit('state', {
          ...state,
          // The immutable logo is sent on join. Avoid repeating up to 280 KB per action.
          settings: r.settings.logo ? { ...r.settings, logo: '' } : r.settings,
          id,
          resetAt: r.resetAt,
          codec,
          historyWithdrawals:
            seat === 0
              ? {
                  undo: removedByStep(r.game, r.past.at(-1)),
                  redo: removedByStep(r.game, r.future.at(-1)),
                }
              : undefined,
          undo: seat === 0 && r.game.phase !== 'VOTE' && !!r.past.length,
          redo: seat === 0 && r.game.phase !== 'VOTE' && !!r.future.length,
          mediaError: r.error,
          frames: r.frames,
          saveError: seat === 0 && r.saveError,
          locked: r.locked,
          kicked: seat === 0 ? revokedSeats(r) : undefined,
        })
      }
    },
  }
  rooms.set(id, r)
  if (persistLegacyVote) persist(r)
  watchVote(r)
  return r
}
function revokedSeats(r: Room) {
  const occupied = new Set(Object.values(r.tokens))
  return r.game.players.map((p) => p.seat).filter((n) => !occupied.has(n))
}

const snapshot = (r: Room): Snapshot => ({
  game: r.game,
  flags: {
    preset: r.settings.preset,
    music: r.settings.music,
    nightMode: r.settings.nightMode,
    spoilers: r.settings.spoilers,
    obsNight: r.settings.obsNight,
    effects: r.settings.effects,
    compat: r.settings.compat,
  },
})
// Keep reconnectable seats, media identities and room links. Discard all match state.
function newGame(r: Room) {
  const { id, host, broadcast, settings } = r
  const game = lobby(settings)
  const occupied = new Set(Object.values(r.tokens))
  game.players = r.game.players
    .filter((p) => occupied.has(p.seat))
    .map(({ seat, mediaSeat, name }) => ({ seat, mediaSeat, name, status: 'ALIVE', fouls: 0 }))
  const clean: RecordData = {
    id,
    host,
    guestKey: r.guestKey,
    delegation: r.delegation,
    broadcast,
    settings,
    game,
    locked: false,
    tokens: r.tokens,
    past: [],
    future: [],
    savedAt: Date.now(),
    resetAt: Date.now(),
  }
  try {
    save('game-' + id, clean)
  } catch {
    // A failed backup write may have replaced the primary checkpoint.
    persist(r)
    throw Error('Не вдалося очистити збереження. Перевірте вільне місце й права запису.')
  }
  Object.assign(r, clean)
  remember(r)
  r.saveError = false
  r.invites.clear()
  r.reactionTimes.clear()
  for (const client of r.clients.keys()) client.emit('freshLobby', clean.resetAt)
  r.notify()
  void lk.sync(r, true)
}
function release(member: Connection) {
  const ticket = lk.tickets.get(member.ticket)
  lk.tickets.delete(member.ticket)
  ticket?.close?.()
}
const join = z.object({
  id: z.string(),
  user: z.enum(['host', 'broadcast', 'play']),
  token: z.string().max(100),
  invite: z.string().max(100).optional(),
  rescue: z.string().max(80).optional(),
  attempt: z
    .string()
    .regex(/^[a-f0-9]{48}$/)
    .optional(),
  name: z.string().trim().max(24).default(''),
  codecs: z
    .array(z.enum(['av1', 'vp9', 'h264']))
    .max(3)
    .default([]),
})
const command = z.object({
  type: z.string().max(32),
  step: z.string().max(60).optional(),
  roles: settingsSchema.shape.roles.optional(),
  targets: z.array(z.int().min(1).max(15)).max(15).optional(),
  seat: z.int().min(1).max(15).optional(),
  target: z.int().min(0).max(15).optional(),
  value: z.union([z.int(), z.string().max(60), z.boolean()]).optional(),
})
io.on('connection', (sock) => {
  let current: Room | undefined,
    allowance = 50,
    windowStart = Date.now()
  // Only disclose the shape of the preview to an invited guest. No seat or media ticket.
  sock.once('previewLayout', (payload, ack) => {
    if (current || typeof ack !== 'function') return
    const request = join.pick({ id: true, invite: true }).safeParse(payload)
    if (!request.success) return
    const r = rooms.get(request.data.id)
    if (r && (!r.guestKey || r.guestKey === request.data.invite)) ack(r.settings.cardLayout)
  })
  sock.on('join', (payload, ack) => {
    if (current || typeof ack !== 'function') return
    try {
      const { id, user, name, codecs, token, invite, rescue, attempt } = join.parse(payload)
      const r = room(id)
      let seat = -1,
        reconnect = token
      const owner = user === 'host' && token === r.host
      if (user === 'host') {
        seat = 0
        if (owner) {
          check(
            local(sock.handshake.address, sock.handshake.headers),
            'Для іншого пристрою створіть посилання у розділі «Віддалений пульт».',
          )
          // A reconnecting owner tab must not displace the invited host.
          if (r.delegation?.claimed)
            return ack({ error: 'Керування передано іншому ведучому.', canReclaim: true })
        } else {
          const grant = r.delegation
          check(
            grant && grant.token === token,
            'Посилання на пульт недійсне або відкликане. Попросіть власника сервера надати нове.',
          )
          if (!grant.claimed) {
            grant.claimed = true
            persist(r)
            if (r.saveError) {
              grant.claimed = false
              throw Error('Не вдалося зберегти передачу пульта. Зверніться до власника сервера.')
            }
            disconnectHost(r, 'delegated')
          }
        }
      } else if (user === 'broadcast') {
        check(token === r.broadcast, 'Потрібне приватне посилання з майстра запуску')
      } else if (rescue) {
        const entry = [...r.invites].find(([, i]) => i.token === rescue && i.until > Date.now())
        check(entry, 'Посилання повернення спливло. Запитайте нове у ведучого.')
        seat = entry[0]
        check(![...r.clients.values()].some((c) => c.seat === seat), 'Місце вже підключене')
        check(Object.values(r.tokens).includes(seat))
        r.invites.delete(seat)
        for (const k of Object.keys(r.tokens)) if (r.tokens[k] === seat) delete r.tokens[k]
        reconnect = secret()
        r.tokens[reconnect] = seat
        persist(r)
      } else if (Object.hasOwn(r.tokens, token)) seat = r.tokens[token]
      else if (attempt && Object.hasOwn(r.tokens, attempt)) {
        reconnect = attempt
        seat = r.tokens[attempt]
      } else {
        check(!token, 'Збережене місце недійсне')
        // An existing seat is authenticated independently of the public invitation.
        check(
          !r.guestKey || invite === r.guestKey,
          'Запрошення замінено. Попросіть у ведучого нове посилання.',
        )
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
        reconnect = attempt || secret()
        r.tokens[reconnect] = seat
        r.game.players.push({ seat, mediaSeat: identity, name, status: 'ALIVE', fouls: 0 })
        r.game.players.sort((a, b) => a.seat - b.seat)
        r.past = []
        r.future = []
        persist(r)
      }
      r.invites.delete(seat)
      for (const [old, m] of r.clients) if (m.seat === seat) old.disconnect(true)
      const ticket = secret()
      current = r
      r.clients.set(sock, { seat, user, codecs, ticket })
      lk.tickets.set(ticket, { room: r, seat: mediaSeat(r.game, seat) })
      const { turn, username, password } = config.network
      ack({
        resetAt: r.resetAt,
        token: reconnect,
        ticket,
        ice: turn ? { urls: turn, username, credential: password } : undefined,
        owner,
        obsPath: owner ? '/broadcast/' + r.id + '#' + r.broadcast : undefined,
        logo: r.settings.logo,
        guestUrl: user === 'host' ? guestUrl(r) : undefined,
      })
      r.notify()
      if (user === 'broadcast') void lk.sync(r, true)
    } catch (e) {
      ack({ error: e instanceof z.ZodError ? 'Перевірте дані для входу' : (e as Error).message })
    }
  })
  let checkAt = 0,
    lastHealth = true
  sock.on('diagnose', async (ack) => {
    if (!current || typeof ack !== 'function') return
    if (Date.now() - checkAt < 1500) return ack({ live: lastHealth, url: publicUrl })
    checkAt = Date.now()
    const r = current
    const live = await lk.health().catch(() => false)
    if (!r.clients.has(sock)) return
    ack({ live, url: publicUrl, mediaPorts: r.clients.get(sock)?.seat === 0 ? mediaPorts : undefined })
    lastHealth = live
    if (live && r.error) void lk.sync(r, true)
  })
  sock.on('inviteSeat', (n, ack) => {
    if (!current || typeof ack !== 'function' || current.clients.get(sock)?.seat !== 0) return
    if (
      !Object.values(current.tokens).includes(n) ||
      [...current.clients.values()].some((c) => c.seat === n)
    )
      return ack('')
    const token = secret()
    current.invites.set(n, { token, until: Date.now() + 600000 })
    ack((publicUrl || '') + '/play/' + current.id + '#return=' + token)
  })
  let frameAt = 0
  sock.on('frame', (payload) => {
    if (!current || Date.now() - frameAt < 100) return
    const seat = current.clients.get(sock)?.seat
    if (seat === undefined || seat < 0) return
    frameAt = Date.now()
    const percent = z.int().min(0).max(100)
    const style = z
      .object({
        mirror: z.boolean(),
        fill: z.boolean(),
        zoom: z.int().min(100).max(200),
        x: percent,
        y: percent,
      })
      .safeParse(payload)
    if (!style.success) return
    current.frames[mediaSeat(current.game, seat)] = style.data
    current.notify()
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
    if (--allowance < 0) {
      if (allowance === -1) sock.emit('warning', 'Забагато дій. Зачекайте кілька секунд і повторіть.')
      return
    }
    try {
      const a = command.parse(payload)
      if (watchVote(r) && ['next', 'pick', 'accept', 'cancel', 'clear'].includes(a.type))
        throw Error('Час голосування минув')
      if (r.game.phase === 'VOTE')
        check(!['undo', 'redo'].includes(a.type), 'Дочекайтеся завершення голосування')
      if (a.type === 'rotateGuests') {
        check(me === 0 && a.value === true)
        rotateGuests(r)
        return
      }
      if (a.type === 'newGame') {
        check(me === 0 && r.game.phase === 'GAME_OVER' && a.value === true)
        return newGame(r)
      }
      if (a.type === 'react' || a.type === 'teamReact') {
        const privateTeam = a.type === 'teamReact'
        check(
          privateTeam === nights.includes(r.game.phase),
          privateTeam
            ? 'Ніч закінчилася. Заяву не надіслано'
            : 'Заявляти публічно можуть лише живі гравці вдень',
        )
        check(
          canReact(
            r.game.phase,
            r.game.players.find((p) => p.seat === me),
          ),
          privateTeam
            ? 'Нічні заяви доступні лише живим учасникам мафії'
            : 'Заявляти й реагувати можуть лише живі гравці вдень',
        )
        check(
          (reactions.includes(String(a.value)) ||
            claims.includes(String(a.value)) ||
            Object.values(opinions).includes(String(a.value))) &&
            (!a.targets || a.targets.every((n) => r.game.players.some((p) => p.seat === n))),
        )
        const now = Date.now()
        check(now - (r.reactionTimes.get(me) ?? 0) >= reactionDuration, reactionWait)
        r.reactionTimes.set(me, now)
        for (const [client, recipient] of r.clients) {
          if (
            privateTeam &&
            (recipient.user !== 'play' ||
              !canReact(
                r.game.phase,
                r.game.players.find((p) => p.seat === recipient.seat),
              ))
          )
            continue
          client.emit('reaction', {
            seat: me,
            value: a.value,
            targets: [...new Set(a.targets)],
            ...(privateTeam && { privateTeam: true }),
          })
        }
        return
      }
      if (
        a.type === 'cardLayout' ||
        a.type === 'obsBar' ||
        a.type === 'obsHeight' ||
        a.type === 'theme'
      ) {
        check(me === 0 && a.value !== undefined)
        if (a.type === 'theme') check(availableThemes().includes(String(a.value)))
        const settings = settingsSchema.parse({ ...r.settings, [a.type]: a.value })
        r.settings = settings
      } else if (a.type === 'composition' || a.type === 'addSeat') {
        check(me === 0 && r.game.phase === 'LOBBY')
        const patch = a.type === 'composition' ? { roles: a.roles } : { seats: r.settings.seats + 1 }
        const result = settingsSchema.safeParse({ ...r.settings, ...patch })
        check(result.success, 'Перевірте кількість ролей, місць і склад мафії')
        r.settings = matchFormat(result.data)
        r.past = []
        r.future = []
      } else if (a.type === 'swap' || a.type === 'removeSeat') {
        const { seat, target } = a
        check(me === 0 && r.game.phase === 'LOBBY' && seat && seat <= r.settings.seats)
        const remove = a.type === 'removeSeat'
        const taken = r.game.players.some((p) => p.seat === seat)
        if (remove) {
          check(!taken, 'Це місце вже зайняте')
          check(r.settings.seats > 4, 'Мінімум 4 місця')
          const result = settingsSchema.safeParse({ ...r.settings, seats: r.settings.seats - 1 })
          check(result.success, 'Спершу зменште кількість спецролей або мафії в меню «Склад»')
          r.settings = matchFormat(result.data)
        } else check(taken && target && target !== seat && target <= r.settings.seats)
        const flip = (n: number) =>
          remove ? (n > seat ? n - 1 : n) : n === seat ? target! : n === target ? seat : n
        for (const pl of r.game.players) {
          pl.mediaSeat ??= pl.seat
          pl.seat = flip(pl.seat)
        }
        r.game.players.sort((a, b) => a.seat - b.seat)
        for (const [key, n] of Object.entries(r.tokens)) r.tokens[key] = flip(n)
        for (const member of r.clients.values()) {
          member.seat = flip(member.seat)
        }
        if (r.game.streamer) r.game.streamer = flip(r.game.streamer)
        if (r.game.restore?.first) r.game.restore.first = flip(r.game.restore.first)
        r.invites.clear()
        r.past = []
        r.future = []
      } else if (a.type === 'lock') {
        check(me === 0 && r.game.phase === 'LOBBY' && typeof a.value === 'boolean')
        r.locked = a.value
      } else if (a.type === 'remove' || a.type === 'leave') {
        const left = a.type === 'leave'
        if (left) {
          check(me > 0 && a.seat === undefined)
          check(a.value === r.game.phase, 'Етап гри змінився. Підтвердьте вихід ще раз.')
        } else check(me === 0)
        const seat = left ? me : a.seat
        check(seat && Object.values(r.tokens).includes(seat))
        if (r.game.phase === 'LOBBY' || r.game.phase === 'DEAL') {
          if (a.value === true) r.locked = true
          r.past = []
        }
        r.future = []
        r.invites.delete(seat)
        const identity = mediaSeat(r.game, seat)
        delete r.frames[identity]
        const g = structuredClone(r.game)
        exclude(g, r.settings, seat, left)
        r.game = g
        for (const [key, n] of Object.entries(r.tokens)) if (n === seat) delete r.tokens[key]
        for (const [c, m] of r.clients)
          if (m.seat === seat) {
            c.emit(left ? 'left' : 'kicked')
            c.disconnect(true)
          }
        // Don't let a late SFU removal disconnect the next occupant.
        r.removing.add(identity)
        void lk.remove(r.id, identity).finally(() => r.removing.delete(identity))
      } else if (a.type === 'undo' || a.type === 'redo') {
        check(me === 0)
        const undo = a.type === 'undo'
        const stack = undo ? r.past : r.future
        const state = stack.at(-1)
        check(state)
        check(
          ['LOBBY', 'DEAL'].includes(r.game.phase) || !['LOBBY', 'DEAL'].includes(state.game.phase),
          'Роздачу вже підтверджено',
        )
        const removals = removedByStep(r.game, state)
        check(
          !removals.length || JSON.stringify(a.targets) === JSON.stringify(removals),
          'Підтвердьте зняття підозри під час зміни ходу',
        )
        stack.pop()
        ;(undo ? r.future : r.past).push(snapshot(r))
        const left = new Set(r.game.players.filter((p) => p.status === 'LEFT').map((p) => p.seat))
        // Undoing a display or media setting cannot retract another person's secret vote.
        if (state.game.phase === 'GAME_OVER' && r.game.phase === 'GAME_OVER') {
          state.game.obsFinale = r.game.obsFinale
          state.game.obsStats = r.game.obsStats
          state.game.mvpPoll = r.game.mvpPoll
          state.game.mvp = r.game.mvp
          state.game.mvpResult = r.game.mvpResult
        }
        r.game = state.game
        Object.assign(r.settings, state.flags)
        for (const n of revokedSeats(r)) exclude(r.game, r.settings, n, left.has(n))
      } else {
        if (a.seat && revokedSeats(r).includes(a.seat)) check(false, 'Цього гравця вже виключено')
        const g = structuredClone(r.game),
          settings = { ...r.settings }
        const displayOnly =
          a.type === 'resultsVisible' || a.type === 'discussion' || a.type === 'obsStats'
        const privateVote = a.type === 'mvp' || a.type === 'closeMvp'
        apply(
          g,
          settings,
          me,
          a,
          privateVote ? Array.from(r.clients.values(), (c) => c.seat) : undefined,
        )
        // Once dealt cards are shown, undo must not reopen the role draft.
        if (r.game.phase === 'DEAL' && g.phase !== 'DEAL') r.past = []
        // A timed ballot is a single undo step. Undo returns to deliberation,
        // never to a partially counted ballot with an expired deadline.
        else if (!privateVote && r.game.phase !== 'VOTE' && !displayOnly) r.past.push(snapshot(r))
        if (r.past.length > 100) r.past.shift()
        if (!displayOnly) r.future = []
        r.game = g
        r.settings = matchFormat(settings)
        if (g.phase !== 'LOBBY') r.locked = true
      }
      if (watchVote(r)) return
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
    if (!m) return
    release(m)
    current.clients.delete(sock)
    if (m?.user === 'broadcast') void lk.sync(current, true)
    current.notify()
  })
})
function disconnectHost(r: Room, reason: 'delegated' | 'revoked') {
  delete r.frames[0]
  for (const [socket, member] of r.clients) {
    if (member.user !== 'host') continue
    socket.emit('hostAccessEnded', reason)
    socket.disconnect(true)
  }
}
function guestUrl(r: Room, base = '') {
  return (publicUrl || base) + '/play/' + r.id + (r.guestKey ? '#invite=' + r.guestKey : '')
}

function rotateGuests(r: Room) {
  r.guestKey = secret()
  r.invites.clear()
  persist(r)
  for (const [socket, member] of r.clients) {
    if (member.user === 'host') socket.emit('guestLink', guestUrl(r), !r.saveError)
  }
}

function links(r: Room, base: string) {
  return {
    obsHeight: r.settings.obsHeight,
    id: r.id,
    play: guestUrl(r, base),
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
    if (req.url !== '/api/health' && (!local(req.ip, req.headers) || req.headers['x-mafia'] !== 'setup'))
      return reply.code(403).send({ error: 'Відкрийте майстер на комп’ютері ведучого через localhost.' })
  }
})
registerUpdates(
  app,
  () => shutdown(42),
  () => io.sockets.sockets.size,
)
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
function availableThemes() {
  const dirs = readdirSync(resolve(www, 'assets/themes')).filter(
    (d) => /^[a-z0-9_-]+$/.test(d) && existsSync(resolve(www, 'assets/themes', d, 'roles.png')),
  )
  return [...new Set(['noir', 'club', ...dirs, 'deco', 'midnight', 'newyear', 'halloween'])]
}
app.get('/api/setup', async (req) => {
  const [live, pub] = await Promise.all([lk.health(), external()])
  const issues: string[] = []
  const settings = { ...config.settings }
  const themes = availableThemes()
  if (!themes.includes(settings.theme)) {
    issues.push('Тема недоступна. Обрано оригінальну тему.')
    settings.theme = 'noir'
  }
  let id = ''
  try {
    id = read('latest', '')
  } catch {
    issues.push('Список останніх ігор відновлено з файлів кімнат.')
  }
  const saved = [...catalog.values()]
    .sort((a, b) => b.at - a.at)
    .slice(0, 10)
    .map((x) => ({ ...x, ...links(room(x.id), 'http://' + req.headers.host) }))
  const recent = saved.find((x) => x.id === id) ?? saved[0]
  return {
    live,
    url: publicUrl,
    public: pub,
    local: !publicUrl,
    tunnel: hasTunnel,
    tunnelState: pub ? 'ready' : tunnelStatus(),
    localOnly,
    mediaPorts,
    settings,
    network: config.network,
    issues,
    port,
    themes,
    recent,
    saved,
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
  const settings = matchFormat(parsed.data)
  const restore = z.object({ restore: z.literal(true) }).safeParse(req.body).success
  const id = Buffer.from(secret(), 'base64url').subarray(0, 6).toString('hex')
  const r = room(id, {
    id,
    settings,
    host: secret(),
    broadcast: secret(),
    tokens: {},
    game: { ...lobby(settings), restore: restore ? { day: 1, assignments: {} } : undefined },
    past: [],
    future: [],
    locked: false,
  })
  config.settings = settings
  save('host-config', config)
  persist(r)
  if (r.saveError)
    return reply.code(503).send({ error: 'Не вдалося записати гру. Перевірте теку даних.' })
  save('latest', id)
  return links(r, 'http://' + req.headers.host)
})
// Only the local wizard or owner panel can manage a room's delegated credentials.
// Keep these outside game snapshots so undo/redo cannot restore revoked access.
const accessRequest = z.object({
  id: z.string().regex(/^[a-f0-9]{12}$/),
  action: z.enum(['status', 'invite', 'revoke', 'rotateHost', 'rotateGuests']),
})
app.post('/api/host-access', async (req, reply) => {
  const parsed = accessRequest.safeParse(req.body)
  if (!parsed.success) return reply.code(400).send({ error: 'Перевірте кімнату й дію.' })
  const { id, action } = parsed.data
  if (!catalog.has(id)) return reply.code(404).send({ error: 'Кімнату не знайдено.' })
  const r = room(id)
  const available = publicUrl.startsWith('https://')
  if (action === 'invite' && !r.delegation) {
    if (!available)
      return reply.code(409).send({ error: 'Для віддаленого пульта потрібна публічна HTTPS-адреса.' })
    r.delegation = { token: secret(), claimed: false }
    persist(r)
    if (r.saveError) {
      delete r.delegation
      return reply.code(503).send({ error: 'Не вдалося зберегти запрошення. Перевірте права запису.' })
    }
  }
  if (action === 'rotateGuests') rotateGuests(r)
  if (action === 'rotateHost') {
    const claimed = r.delegation?.claimed
    r.host = secret()
    if (r.delegation) r.delegation = { token: secret(), claimed: false }
    persist(r)
    if (claimed) {
      disconnectHost(r, 'revoked')
      await lk.remove(id, 0)
    } else {
      for (const [socket, member] of r.clients)
        if (member.user === 'host') socket.emit('ownerLink', r.host)
    }
  }
  if (action.startsWith('rotate') && r.saveError)
    return reply.code(503).send({
      error: 'Посилання змінено лише до перезапуску сервера. Перевірте права запису й повторіть дію.',
    })
  if (action === 'revoke') {
    const claimed = r.delegation?.claimed
    delete r.delegation
    persist(r)
    if (claimed) {
      disconnectHost(r, 'revoked')
      await lk.remove(id, 0)
    }
    if (r.saveError)
      return reply.code(503).send({
        error:
          'Доступ закрито, але зміни не збережені на диск. Перевірте права запису та повторіть відкликання.',
      })
  }
  return {
    links: links(r, 'http://' + req.headers.host),
    available,
    enabled: !!r.delegation,
    claimed: !!r.delegation?.claimed,
    online: !!r.delegation?.claimed && [...r.clients.values()].some((c) => c.user === 'host'),
    url: r.delegation && available ? publicUrl + '/host/' + id + '#' + r.delegation.token : undefined,
  }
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
