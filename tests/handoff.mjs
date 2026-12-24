// Exercise an HTTPS handoff without opening a public tunnel or using a real room.
import assert from 'node:assert/strict'
import { chromium } from '@playwright/test'
import { execFileSync, spawn } from 'node:child_process'
import { randomBytes } from 'node:crypto'
import { once } from 'node:events'
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { connect } from 'node:net'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createServer } from 'node:tls'
import { setTimeout as wait } from 'node:timers/promises'

const dir = mkdtempSync(join(tmpdir(), 'mafia-handoff-'))
const key = join(dir, 'local.key'),
  cert = join(dir, 'local.pem')
const base = 'http://127.0.0.1:3467'
const headers = { 'x-mafia': 'setup', 'content-type': 'application/json' }
const secret = randomBytes(32).toString('hex')
let server, live, browser, tunnel, url
async function stop(child) {
  if (!child || child.exitCode !== null || child.signalCode) return
  const exited = once(child, 'exit')
  child.kill('SIGTERM')
  // LiveKit may keep draining disconnected test peers after both browsers exit.
  const timeout = setTimeout(() => child.kill('SIGKILL'), 3000)
  await exited
  clearTimeout(timeout)
}
async function boot() {
  server = spawn(process.execPath, ['dist/server.mjs'], {
    stdio: 'ignore',
    env: {
      ...process.env,
      PORT: '3467',
      BIND: '127.0.0.1',
      MAFIA_PORTABLE: '0',
      LOCAL_ONLY: '0',
      DATA_DIR: dir,
      MAFIA_BIN_DIR: dir,
      PUBLIC_URL: url,
      NODE_EXTRA_CA_CERTS: cert,
      LIVEKIT_URL: 'http://127.0.0.1:7985',
      LIVEKIT_API_KEY: 'test',
      LIVEKIT_API_SECRET: secret,
    },
  })
  for (let i = 0; i < 100; i++) {
    const data = await fetch(base + '/api/setup', { headers })
      .then((r) => r.json())
      .catch(() => null)
    if (data?.live && data.public) return data
    await wait(250)
  }
  throw Error('Isolated setup did not become ready')
}
try {
  execFileSync(
    'openssl',
    [
      'req',
      '-x509',
      '-newkey',
      'rsa:2048',
      '-nodes',
      '-days',
      '1',
      '-subj',
      '/CN=127.0.0.2',
      '-addext',
      'subjectAltName=IP:127.0.0.2',
      '-out',
      cert,
      '-keyout',
      key,
    ],
    { stdio: 'ignore' },
  )
  tunnel = createServer({ cert: readFileSync(cert), key: readFileSync(key) }, (client) => {
    const upstream = connect(3467, '127.0.0.1')
    for (const [a, b] of [
      [client, upstream],
      [upstream, client],
    ]) {
      a.on('error', () => b.destroy())
      a.on('close', () => b.destroy())
      a.pipe(b)
    }
  })
  tunnel.listen(0, '127.0.0.2')
  await once(tunnel, 'listening')
  url = 'https://127.0.0.2:' + tunnel.address().port
  const config = join(dir, 'live.json')
  writeFileSync(
    config,
    JSON.stringify({
      port: 7985,
      bind_addresses: ['127.0.0.1'],
      keys: { test: secret },
      rtc: {
        tcp_port: 7986,
        udp_port: 7987,
        enable_loopback_candidate: true,
        interfaces: { includes: ['lo'] },
      },
    }),
  )
  live = spawn(join(process.env.MAFIA_BIN_DIR || 'bin', 'livekit-server'), ['--config', config], {
    stdio: 'ignore',
    detached: true,
    env: { PATH: process.env.PATH },
  })
  const { settings } = await boot()
  const create = () =>
    fetch(base + '/api/create', { headers, method: 'POST', body: JSON.stringify(settings) }).then((r) =>
      r.json(),
    )
  const other = await create(),
    links = await create()
  const access = async (action) => {
    const response = await fetch(base + '/api/host-access', {
      headers,
      method: 'POST',
      body: JSON.stringify({ id: links.id, action }),
    })
    assert.ok(response.ok)
    return response.json()
  }
  browser = await chromium.launch({
    executablePath: process.env.CHROME || undefined,
    args: ['--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream'],
  })
  const owner = await browser.newPage({ viewport: { width: 1280, height: 800 } })
  const guest = await browser.newPage({
    ignoreHTTPSErrors: true,
    viewport: { width: 1024, height: 768 },
  })
  const errors = []
  for (const page of [owner, guest]) {
    page.on('pageerror', (e) => errors.push(e.message))
    page.setDefaultTimeout(45000)
  }
  const openPanel = (p) => p.getByRole('button', { name: 'Застосувати', exact: true }).click()
  const close = (p) => p.getByRole('button', { name: 'Закрити', exact: true }).click()
  const grantName = 'Створити приватне посилання'
  await owner.goto(base + '/setup')
  await owner.getByText('Повернутися до кімнати ' + links.id).click()
  await owner.getByRole('button', { name: grantName }).click()
  await owner.getByTitle('QR-код віддаленого пульта').click()
  await owner.locator('.host-access .room-qr svg').waitFor()
  await owner.setViewportSize({ width: 375, height: 815 })
  assert.ok(await owner.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1))
  if (process.env.SHOTS)
    await owner.locator('.host-access').screenshot({
      path: process.env.SHOTS + '/handoff.png',
      mask: [owner.locator('.host-access .room-qr svg')],
    })
  await owner.setViewportSize({ width: 1280, height: 800 })
  const pending = await access('status')
  assert.ok(pending.enabled && !pending.claimed)
  const invitation = new URL(pending.url)
  assert.equal(invitation.origin, url)
  assert.equal(invitation.pathname, '/host/' + links.id)
  assert.ok(
    invitation.hash &&
      invitation.hash !== new URL(links.host).hash &&
      invitation.hash !== new URL(links.broadcast).hash,
  )
  await guest.goto(url + '/host/' + other.id + invitation.hash)
  await guest.getByText(/Посилання на пульт недійсне/).waitFor()
  for (const path of ['setup', 'host-access']) {
    const response = await guest.request.fetch(url + '/api/' + path, {
      headers,
      ...(path === 'setup' ? {} : { method: 'POST', data: { id: links.id, action: 'revoke' } }),
    })
    assert.equal(response.status(), 403)
  }
  await guest.goto(links.host.replace(base, url))
  await guest.getByText(/Для іншого пристрою/).waitFor()
  await owner.goto(links.host)
  await openPanel(owner)
  await owner.getByTitle('Налаштування').click()
  await owner.getByText('Відкликати посилання').waitFor()
  await close(owner)
  await guest.goto(url + '/')
  await guest.goto(invitation.href)
  await openPanel(guest)
  await owner.getByText('Пульт передано іншому ведучому').waitFor()
  await guest.waitForFunction(() => document.querySelector('[data-seat="0"] video')?.videoWidth > 0)
  await guest.getByTitle('Закрити лобі').click()
  await guest.getByTitle('Відкрити лобі').waitFor()
  await guest.getByTitle('Налаштування').click()
  assert.equal(await guest.locator('.host-access, a[href="/setup"], a[href*="/broadcast/"]').count(), 0)
  await close(guest)
  await owner.reload()
  await owner.getByText('Пульт передано іншому ведучому').waitFor()
  assert.ok((await access('status')).online)
  await guest.reload()
  await openPanel(guest)
  await guest.getByTitle('Відкрити лобі').waitFor()
  const reclaim = owner.getByRole('button', { name: 'Повернути пульт собі' })
  owner.once('dialog', (d) => d.accept())
  await reclaim.click()
  await guest.getByText('Власник сервера повернув пульт').waitFor()
  await openPanel(owner)
  await owner.getByTitle('Відкрити лобі').waitFor()
  await owner.waitForFunction(() => document.querySelector('[data-seat="0"] video')?.videoWidth > 0)
  assert.ok(!(await access('status')).enabled)
  await guest.reload()
  await guest.getByText(/Посилання на пульт недійсне/).waitFor()
  const newGrant = await access('invite')
  assert.ok(newGrant.url !== invitation.href)
  await access('revoke')
  await guest.goto(url + '/')
  await guest.goto(newGrant.url)
  await guest.getByText(/Посилання на пульт недійсне/).waitFor()
  assert.ok(await owner.getByTitle('Відкрити лобі').isVisible())
  const active = await access('invite')
  await guest.goto(url + '/')
  await guest.goto(active.url)
  await openPanel(guest)
  await owner.getByText('Пульт передано іншому ведучому').waitFor()
  await owner.goto(base + '/setup')
  await owner.getByText('Повернутися до кімнати ' + links.id).click()
  for (const title of ['Замінити посилання для гостей', 'Замінити посилання ведучого']) {
    owner.once('dialog', (d) => d.accept())
    await owner.getByRole('button', { name: title }).click()
    await owner
      .getByText(title.endsWith('гостей') ? /Запрошення оновлено/ : /Посилання ведучого замінено/)
      .waitFor()
  }
  await guest.getByText('Власник сервера повернув пульт').waitFor()
  const fresh = await access('status')
  assert.ok(
    fresh.url !== active.url &&
      !fresh.claimed &&
      fresh.links.host !== links.host &&
      fresh.links.play !== links.play,
  )
  assert.ok(fresh.links.broadcast === links.broadcast)
  await guest.reload()
  await guest.getByText(/Посилання на пульт недійсне/).waitFor()
  await guest.goto(url + '/')
  await guest.goto(fresh.url)
  await openPanel(guest)
  await guest.getByTitle('Відкрити лобі').waitFor()
  assert.deepEqual(errors, [])
  await browser.close()
  await stop(server)
  await boot()
  const saved = await access('status')
  assert.ok(
    saved.claimed &&
      saved.url === fresh.url &&
      saved.links.play === fresh.links.play &&
      saved.links.host === fresh.links.host,
  )
  await access('revoke')
  await stop(server)
  await boot()
  assert.ok(!(await access('status')).enabled)
  console.log('HTTPS host handoff, owner recovery, room isolation and persistent revocation OK')
} finally {
  await browser?.close()
  tunnel?.close()
  await stop(server)
  await stop(live)
  rmSync(dir, { recursive: true, force: true })
}
