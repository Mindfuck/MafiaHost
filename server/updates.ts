import { spawn } from 'node:child_process'
import { createHash } from 'node:crypto'
import { createWriteStream } from 'node:fs'
import { mkdir, rm } from 'node:fs/promises'
import { join } from 'node:path'
import { pipeline } from 'node:stream/promises'
import type { FastifyInstance } from 'fastify'
import { z } from 'zod'
import { version } from '../package.json'
import type { UpdateInfo } from '../shared/model'

const repo = 'Mindfuck/MafiaHost'
const latest = 'https://api.github.com/repos/' + repo + '/releases/latest'
const safeVersion = /^v(0|[1-9]\d{0,7})\.(0|[1-9]\d{0,7})\.(0|[1-9]\d{0,7})$/
export function newer(tag: string, current: string) {
  if (!safeVersion.test(tag)) return false
  const other = current.split('.').map(Number)
  const parts = tag.slice(1).split('.').map(Number)
  for (let i = 0; i < 3; i++) if (parts[i] !== other[i]) return parts[i] > other[i]
  return false
}
export function assetName(os: string, arch: string, tag?: string) {
  if (tag !== undefined && !safeVersion.test(tag)) return
  const prefix = tag ? 'MafiaHost-' + tag + '-' : 'MafiaHost-'
  if (os === 'darwin' && (arch === 'x64' || arch === 'arm64')) return prefix + 'macos-' + arch + '.zip'
  if (arch === 'x64' && (os === 'linux' || os === 'win32'))
    return prefix + (os === 'win32' ? 'win' : 'linux') + '.zip'
}
const metadata = z.object({
  tag_name: z.string().regex(safeVersion),
  draft: z.literal(false),
  prerelease: z.literal(false),
  body: z.string().nullish(),
  assets: z.array(
    z.object({ name: z.string(), size: z.number(), digest: z.string().nullish(), state: z.string() }),
  ),
})
export function releaseFrom(value: unknown, current: string, os: string, arch: string) {
  const release = metadata.parse(value)
  const tag = release.tag_name
  const tagged = release.assets.find((a) => a.name === assetName(os, arch, tag))
  // Only fall back for older releases. An invalid versioned asset must fail verification.
  const asset = tagged ?? release.assets.find((a) => a.name === assetName(os, arch))
  const valid =
    asset &&
    asset.state === 'uploaded' &&
    asset.size > 0 &&
    asset.size <= 512 * 1024 * 1024 &&
    asset.digest &&
    /^sha256:[a-f0-9]{64}$/.test(asset.digest)
  return {
    tag,
    available: newer(tag, current),
    notes: release.body?.trim().slice(0, 6000) || '',
    package: valid
      ? {
          url: 'https://github.com/' + repo + '/releases/download/' + tag + '/' + asset.name,
          size: asset.size,
          hash: asset.digest!.slice(7),
        }
      : undefined,
  }
}
type Release = ReturnType<typeof releaseFrom>
export async function downloadPackage(
  asset: NonNullable<Release['package']>,
  path: string,
  progress: (percent: number) => void,
  request: typeof fetch = fetch,
) {
  const signal = AbortSignal.timeout(15 * 60 * 1000)
  let url = new URL(asset.url)
  for (let i = 0; i < 5; i++) {
    if (
      url.protocol !== 'https:' ||
      !['github.com', 'release-assets.githubusercontent.com', 'objects.githubusercontent.com'].includes(
        url.host,
      ) ||
      url.username ||
      url.password
    )
      throw Error('redirect')
    const response = await request(url, {
      signal,
      redirect: 'manual',
      headers: { 'User-Agent': 'MafiaHost-Updater' },
    })
    if (response.status >= 300 && response.status < 400 && response.headers.has('location')) {
      await response.body?.cancel()
      url = new URL(response.headers.get('location')!, url)
      continue
    }
    if (response.status !== 200 || !response.body) throw Error('download')
    const hash = createHash('sha256')
    let bytes = 0
    const reader = response.body.getReader()
    async function* chunks() {
      try {
        while (true) {
          const { value, done } = await reader.read()
          if (done) break
          bytes += value.length
          if (bytes > asset.size) throw Error('size')
          hash.update(value)
          progress(Math.floor((bytes * 100) / asset.size))
          yield value
        }
      } finally {
        await reader.cancel()
      }
    }
    await pipeline(chunks(), createWriteStream(path, { flags: 'wx', mode: 0o600 }), { signal })
    if (bytes !== asset.size || hash.digest('hex') !== asset.hash) throw Error('digest')
    return
  }
  throw Error('redirect')
}

export function registerUpdates(app: FastifyInstance, restart: () => void, connected: () => number) {
  const launcher = process.env.MAFIA_LAUNCHER
  const stage = process.env.MAFIA_UPDATE_DIR
  let status: UpdateInfo['status'] = 'idle',
    progress = 0,
    message = '',
    checked = 0
  let last: Release | undefined, pending: Promise<void> | undefined
  async function checkLatest() {
    if (pending) return pending
    pending = (async () => {
      try {
        const res = await fetch(latest, {
          redirect: 'error',
          signal: AbortSignal.timeout(12000),
          headers: {
            Accept: 'application/vnd.github+json',
            'User-Agent': 'MafiaHost-Updater',
            'X-GitHub-Api-Version': '2026-03-10',
          },
        })
        if (!res.ok) throw Error()
        last = releaseFrom(await res.json(), version, process.platform, process.arch)
        checked = Date.now()
        message = ''
      } catch {
        message = 'Не вдалося перевірити релізи GitHub. Спробуйте пізніше.'
        throw Error('check')
      }
    })().finally(() => {
      pending = undefined
    })
    return pending
  }
  function state(): UpdateInfo {
    return {
      current: version,
      tag: last?.tag,
      available: !!last?.available,
      notes: last?.available ? last.notes : '',
      portable: !!(launcher && stage),
      verified: !!last?.package,
      progress,
      status,
      message,
      connected: connected(),
    }
  }
  async function install(tag: string, exe: string, dir: string) {
    let created = false
    try {
      await checkLatest()
      if (!last?.available || last.tag !== tag || !last.package) throw Error('changed')
      await mkdir(dir, { mode: 0o700 })
      created = true
      status = 'downloading'
      await downloadPackage(last.package, join(dir, 'release.zip'), (n) => {
        progress = n
      })
      status = 'preparing'
      await new Promise<void>((resolve, reject) => {
        const child = spawn(exe, ['--prepare-update', last!.package!.hash], {
          stdio: 'ignore',
          windowsHide: true,
          timeout: 180000,
        })
        child.on('error', reject)
        child.on('exit', (code) => (code === 0 ? resolve() : reject(Error('extract'))))
      })
      status = 'restarting'
      setTimeout(restart, 1600)
    } catch (error) {
      if (created) await rm(dir, { recursive: true, force: true }).catch(() => {})
      status = 'idle'
      if (!message)
        message =
          (error as Error).message === 'changed'
            ? 'Перелік релізів змінився. Перевірте версію ще раз.'
            : 'Завантаження або перевірка архіву не вдалися. Перевірте мережу, вільне місце та право запису. Поточна версія працює.'
    }
  }
  app.get('/api/update', async (req) => {
    const query = req.query as { check?: string; state?: string }
    if (
      status === 'idle' &&
      query.state !== '1' &&
      (Date.now() - checked >= 30 * 60 * 1000 || query.check === '1')
    )
      await checkLatest().catch(() => {})
    return state()
  })
  app.post('/api/update', async (req, reply) => {
    const choice = z
      .object({ tag: z.string().regex(safeVersion) })
      .strict()
      .safeParse(req.body)
    if (
      !choice.success ||
      !last?.available ||
      choice.data.tag !== last.tag ||
      !last.package ||
      !launcher ||
      !stage ||
      status !== 'idle'
    )
      return reply.code(409).send({ error: 'Оновлення недоступне. Перевірте релізи знову.' })
    status = 'checking'
    progress = 0
    message = ''
    void install(choice.data.tag, launcher, stage)
    return state()
  })
}
