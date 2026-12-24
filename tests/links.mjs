import assert from 'node:assert/strict'
import { chromium } from '@playwright/test'
import { io } from 'socket.io-client'

const base = process.env.BASE_URL || 'http://127.0.0.1:3000'
const headers = { 'x-mafia': 'setup', 'content-type': 'application/json' }
const { settings } = await (await fetch(base + '/api/setup', { headers })).json()
const links = await (
  await fetch(base + '/api/create', {
    headers,
    method: 'POST',
    body: JSON.stringify({ ...settings, seats: 11, effects: true, cardLayout: 'standard' }),
  })
).json()
const browser = await chromium.launch({
  executablePath: process.env.CHROME,
  args: ['--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream'],
})
const sockets = []
async function join(name, extra = {}) {
  const s = io(base, { transports: ['websocket'], forceNew: true })
  sockets.push(s)
  const result = await s
    .timeout(10000)
    .emitWithAck('join', { user: 'play', id: links.id, name, token: '', ...extra })
  return { s, ...result }
}
async function verifyGrid(p, width, height) {
  await p.setViewportSize({ width, height })
  await p.waitForFunction(() => {
    const grid = document.querySelector('.matrix.uniform')
    if (!grid || grid.children.length !== 12) return false
    const rect = grid.getBoundingClientRect()
    const tiles = [...grid.children].map((t) => t.getBoundingClientRect())
    return tiles.every(
      (t) =>
        t.height > 10 &&
        Math.abs(t.width / t.height - 4 / 3) < 0.002 &&
        Math.abs(t.width - tiles[0].width) < 1 &&
        t.top >= rect.top - 1 &&
        t.left >= rect.left - 1 &&
        t.right <= rect.right + 1 &&
        t.bottom <= rect.bottom + 1,
    )
  })
}
try {
  const first = await join('Оля')
  assert.ok(first.ticket && !first.guestUrl)
  const host = await browser.newPage()
  host.setDefaultTimeout(35000)
  await host.goto(links.host)
  const close = () => host.getByRole('button', { name: 'Закрити', exact: true }).click()
  await close()
  for (const [w, h] of [
    [1440, 900],
    [390, 855],
    [900, 760],
  ])
    await verifyGrid(host, w, h)
  if (process.env.SHOTS) await host.screenshot({ path: process.env.SHOTS + '/uniform.png' })
  await host.getByTitle('Налаштування').click()
  const replace = host.getByText('Замінити посилання для гостей')
  const guest = host.getByRole('link', { name: 'Гості', exact: true })
  const rotate = async () => {
    const before = await guest.getAttribute('href')
    host.once('dialog', (d) => d.accept())
    await replace.click()
    await host.waitForFunction(
      (before) => document.querySelector('.game-links a')?.href !== before,
      before,
    )
    return guest.getAttribute('href')
  }
  const newer = await rotate()
  assert.ok(new URL(newer).hash.startsWith('#invite='))
  assert.match((await join('Без ключа')).error, /Запрошення замінено/)
  const latest = await rotate()
  assert.match(
    (await join('Старий ключ', { invite: new URL(newer).hash.slice(8) })).error,
    /Запрошення замінено/,
  )
  assert.ok(first.s.connected)
  first.s.disconnect()
  assert.equal((await join('', { token: first.token })).token, first.token)
  const player = await browser.newPage()
  await player.goto(latest)
  await player.getByPlaceholder('Введіть ім’я').fill('Іван')
  await player.getByText('Сісти за стіл').click()
  await player.locator('[data-seat="2"]:not(.vacant)').waitFor()
  assert.equal(new URL(player.url()).hash, '')
  await verifyGrid(player, 390, 840)
  const obs = await browser.newPage()
  await obs.goto(links.broadcast)
  await verifyGrid(obs, 1920, 1080)
  host.once('dialog', (d) => d.accept())
  await host.getByText('Замінити посилання ведучого').click()
  await host.waitForFunction((old) => location.href !== old, links.host)
  const current = host.url()
  assert.match(
    (await join('', { user: 'host', token: new URL(links.host).hash.slice(1) })).error,
    /недійсне/,
  )
  await host.reload()
  await close()
  await host.getByTitle('Налаштування').click()
  assert.equal(await guest.getAttribute('href'), latest)
  assert.equal(current, host.url())
  await host.getByLabel('Анімації на цьому пристрої').uncheck()
  await host.locator('.table[data-lite]').waitFor()
  assert.equal(await player.locator('.table[data-lite]').count(), 0)
  assert.equal(await obs.locator('.table[data-lite]').count(), 0)
  await host.getByLabel('Картки за загальним столом').selectOption('auto')
  await player.locator('.matrix:not(.uniform)').waitFor()
  await obs.locator('.matrix:not(.uniform)').waitFor()
  console.log(
    'Rotated host and guest URLs, uninterrupted seats, old links denied and equal 4:3 cards across clients OK',
  )
} finally {
  for (const s of sockets) s.disconnect()
  await browser.close()
}
