import { randomBytes } from 'node:crypto'
import { existsSync, readFileSync, writeFileSync, renameSync, mkdirSync } from 'node:fs'
import { networkInterfaces } from 'node:os'
import { resolve } from 'node:path'
import { createServer } from 'node:net'
import { createSocket } from 'node:dgram'
import { spawn, type ChildProcess } from 'node:child_process'
import { z } from 'zod'
import {
  modes,
  preset,
  scenes,
  customFormat,
  matchFormat,
  type Settings,
  type Network,
} from '../shared/model'

export const secret = () => randomBytes(24).toString('base64url')
export const data = resolve(process.env.DATA_DIR || 'data')
mkdirSync(data, { recursive: true, mode: 0o700 })
export function save(file: string, value: unknown) {
  const path = resolve(data, file + '.json')
  const body = JSON.stringify(value)
  const durable = file.startsWith('game-') || file === 'latest' || file === 'host-config'
  const commit = (name: string) => {
    writeFileSync(name + '.tmp', body, { mode: 0o600, flush: durable })
    renameSync(name + '.tmp', name)
  }
  commit(path)
  // Keep a second complete checkpoint even for revocations and seat swaps.
  if (durable) commit(path + '.backup')
}
export function read<T>(file: string, def: T): T {
  const path = resolve(data, file + '.json')
  if (!existsSync(path) && !existsSync(path + '.backup')) return def
  try {
    return JSON.parse(readFileSync(path, 'utf8'))
  } catch {
    return JSON.parse(readFileSync(path + '.backup', 'utf8'))
  }
}
const count = z.int().min(0).max(14),
  single = z.int().min(0).max(1),
  flag = z.boolean()
export const settingsSchema = z
  .object({
    preset: z.int().min(0).max(customFormat),
    voteSeconds: z.int().min(1).max(120).default(5),
    sequential: flag.default(false),
    candidateSeconds: z.int().min(3).max(5).default(5),
    tiePolicy: z.enum(['none', 'all', 'one']).default('none'),
    speech: z.int().min(10).max(600),
    fouls: z.int().min(1).max(4),
    seats: z.int().min(4).max(15),
    roles: z.object({
      don: single,
      mafia: count,
      sheriff: single,
      doctor: single,
      maniac: single,
      escort: single,
    }),
    quality: z.enum(['low', 'balance', 'high', 'stream', 'ultra']),
    obsOnly1080: flag.default(true),
    obsBar: z.enum(['small', 'medium', 'large']).default('large'),
    cardLayout: z.enum(['wide', 'auto', 'standard']).default('wide'),
    obsHeight: z.literal(Object.keys(scenes).map(Number) as (keyof typeof scenes)[]).default(1080),
    dayMode: z.enum(Object.keys(modes) as [keyof typeof modes]),
    nightMode: z
      .enum(Object.keys(modes) as [keyof typeof modes])
      .transform((mode) => (mode === 'HOST_MANUAL' ? ('HOST_ASSISTED' as const) : mode)),
    peaceful: flag,
    reveal: flag,
    mustNominate: flag.default(true),
    allowPass: flag.default(true),
    selfHealLimit: z.int().min(0).max(99).default(0),
    selfHeal: flag,
    spoilers: flag,
    obsNight: flag.default(true),
    effects: flag,
    sfx: flag,
    music: flag.default(false),
    compat: flag,
    theme: z.string().regex(/^[a-z0-9_-]{1,40}$/),
    accent: z.string().regex(/^#[a-f0-9]{6}$/i),
    logo: z
      .string()
      .max(280000)
      .regex(/^(data:image\/(png|jpeg|webp);base64,[a-zA-Z0-9+/=]+)?$/),
  })
  .refine(
    (s) =>
      Object.values(s.roles).reduce((n, x) => n + x, 0) <= s.seats &&
      s.roles.mafia + s.roles.don > 0 &&
      (s.roles.mafia + s.roles.don) * 2 < s.seats,
  )
export const networkSchema = z.object({
  domain: z
    .string()
    .max(250)
    .regex(/^([a-z0-9.-]+\.[a-z]{2,})?$/i),
  token: z.string().trim().max(4096).regex(/^\S*$/),
  turn: z
    .string()
    .max(512)
    .regex(/^(turns?:[\w.-]+(:\d{1,5})?(\?transport=(tcp|udp))?)?$/),
  username: z.string().max(512),
  password: z.string().max(512),
})
export const blank: Network = { domain: '', token: '', turn: '', username: '', password: '' }
export const config = read('host-config', {
  key: 'mh' + secret(),
  secret: secret(),
  settings: preset() as Settings,
  network: blank,
})
config.settings = {
  ...preset(),
  ...config.settings,
  // Before timed voting the wizard saved music on even without a user choice.
  music: config.settings.voteSeconds !== undefined && !!config.settings.music,
}
if (config.settings.nightMode === 'HOST_MANUAL') config.settings.nightMode = 'HOST_ASSISTED'
config.settings = matchFormat(config.settings)
save('host-config', config)
export const portable = process.env.MAFIA_PORTABLE === '1'
const bin = (name: string) =>
  resolve(process.env.MAFIA_BIN_DIR || 'bin', name + (process.platform === 'win32' ? '.exe' : ''))
export async function free(port: number, udp = false): Promise<number> {
  return new Promise((res, rej) => {
    const sock = udp ? createSocket('udp4') : createServer()
    sock.once('error', (e: NodeJS.ErrnoException) =>
      e.code === 'EADDRINUSE' || e.code === 'EACCES' ? res(free(port + 1, udp)) : rej(e),
    )
    const done = () => sock.close(() => res(port))
    if ('listen' in sock) sock.listen(port, done)
    else sock.bind(port, done)
  })
}
let live: ChildProcess | undefined, tunnel: ChildProcess | undefined
export const localOnly = process.env.LOCAL_ONLY === '1'
export let publicUrl = localOnly ? '' : process.env.PUBLIC_URL?.replace(/\/$/, '') || ''
export const hasTunnel = !localOnly && existsSync(bin('cloudflared'))
let stopping = false,
  tunnelRetry: ReturnType<typeof setTimeout> | undefined
export function stop() {
  stopping = true
  clearTimeout(tunnelRetry)
  tunnel?.kill()
  live?.kill()
}
let tunnelSince = Date.now()
let tunnelFailed = false
export function tunnelStatus() {
  if (!hasTunnel && !publicUrl) return 'local'
  if (tunnelFailed) return 'stopped'
  if (Date.now() - tunnelSince > 90000) return 'late'
  return publicUrl ? 'checking' : 'starting'
}
export function openTunnel(port: number, quick = false, attempt = 0) {
  if (!hasTunnel || stopping) return
  clearTimeout(tunnelRetry)
  tunnelSince = Date.now()
  tunnelFailed = false
  const { domain, token } = config.network
  const named = !quick && domain && token
  tunnel?.kill()
  publicUrl = named ? 'https://' + domain : ''
  const args = named ? ['run'] : ['--url', 'http://127.0.0.1:' + port]
  const proc = spawn(bin('cloudflared'), ['tunnel', '--no-autoupdate', ...args], {
    windowsHide: true,
    env: { ...process.env, TUNNEL_TOKEN: named ? token : '' },
  })
  tunnel = proc
  const parse = (buf: Buffer) => {
    const result = buf.toString().match(/https:\/\/(?!api\.)[\w-]+\.trycloudflare\.com\b/i)
    if (proc === tunnel && !named && result) publicUrl = result[0]
  }
  proc.stderr.on('data', parse)
  proc.stdout.on('data', parse)
  const gone = () => {
    if (tunnel === proc && !stopping) {
      tunnel = undefined
      tunnelRetry = setTimeout(
        () => openTunnel(port, quick, attempt + 1),
        Math.min(60000, 3000 * 2 ** Math.min(attempt, 5)),
      )
      publicUrl = ''
      tunnelFailed = true
    }
  }
  proc.on('exit', gone).on('error', gone)
}
export let mediaPorts: { tcp: number; udp: number } | undefined
export async function startLive(port: number, attempt = 0) {
  if (stopping) return
  const tcp = await free(port + 1),
    udp = await free(7882, true)
  mediaPorts = { tcp, udp }
  // Exclude duplicate addresses (e.g. VPN adapters) to avoid binding the same UDP port twice.
  const seen = new Set<string>()
  const excludes = Object.entries(networkInterfaces())
    .filter(([, entries]) => {
      const ips = entries?.map((x) => x.address) || []
      if (ips.some((ip) => seen.has(ip))) return true
      ips.forEach((ip) => seen.add(ip))
      return false
    })
    .map(([name]) => name)
  const spec = {
    port,
    logging: { level: 'warn' },
    bind_addresses: ['127.0.0.1'],
    keys: { [config.key]: config.secret },
    rtc: {
      tcp_port: tcp,
      udp_port: udp,
      use_external_ip: !localOnly,
      // Keep same-machine and LAN routes when a router cannot hairpin the public address.
      advertise_internal_ip: !localOnly,
      enable_loopback_candidate: true,
      interfaces:
        localOnly && process.platform !== 'win32'
          ? { includes: [process.platform === 'darwin' ? 'lo0' : 'lo'] }
          : { excludes },
    },
  }
  save('livekit', spec)
  if (stopping) return
  const proc = (live = spawn(bin('livekit-server'), ['--config', resolve(data, 'livekit.json')], {
    windowsHide: true,
    stdio: 'inherit',
  }))
  const started = Date.now()
  proc.once('error', () => console.error('LiveKit unavailable'))
  proc.once('close', () => {
    if (stopping || proc !== live) return
    const n = Date.now() - started > 60000 ? 0 : attempt
    setTimeout(
      () => void startLive(port, n + 1).catch(() => console.error('LiveKit restart failed')),
      Math.min(30000, 1500 * 2 ** Math.min(n, 5)),
    )
  })
  console.log('LiveKit ICE TCP', tcp, 'UDP', udp)
}
