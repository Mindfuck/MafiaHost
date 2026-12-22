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
    body: JSON.stringify({
      ...settings,
      restore: true,
      dayMode: 'AUTO',
      sequential: true,
      candidateSeconds: 5,
      tiePolicy: 'one',
      mustNominate: false,
      effects: false,
      seats: 6,
      roles: { mafia: 0, don: 1, sheriff: 0, doctor: 0, escort: 0, maniac: 0 },
    }),
  })
).json()
const sockets = [],
  warnings = []
async function connect(name = '') {
  const s = io(base, { transports: ['websocket'], forceNew: true, reconnection: false })
  sockets.push(s)
  s.on('warning', (message) => warnings.push(message))
  const result = await s.timeout(10000).emitWithAck('join', {
    name,
    id: links.id,
    user: name ? 'play' : 'host',
    token: name ? '' : new URL(links.host).hash.slice(1),
  })
  assert.ok(result.ticket, result.error)
  return s
}
const browser = await chromium.launch({
  executablePath: process.env.CHROME || undefined,
  args: [
    '--use-fake-device-for-media-stream',
    '--use-fake-ui-for-media-stream',
    '--autoplay-policy=no-user-gesture-required',
  ],
})
async function shot(page, name) {
  if (process.env.SHOTS) await page.screenshot({ path: process.env.SHOTS + '/' + name + '.png' })
}
try {
  const host = await connect()
  const act = (type, extra) => host.emit('act', { type, ...extra })
  const guest = await browser.newPage({ viewport: { width: 390, height: 844 } })
  guest.setDefaultTimeout(45000)
  await guest.goto(links.play)
  await guest.getByPlaceholder('Введіть ім’я').fill('Олена')
  await guest.getByText('Сісти за стіл').click()
  await guest.locator('[data-seat="1"] .caption b').waitFor()
  for (const name of ['Андрій', 'Богдан', 'Максим', 'Юля', 'Марта']) await connect(name)
  for (let seat = 1; seat <= 6; seat++) act('restoreRole', { seat, value: seat === 6 ? 'don' : 'civil' })
  act('restoreStart', { value: 'DAY' })
  act('next')
  for (let i = 1; i <= 6; i++) {
    if (i === 1 || i === 3) act('nominate', { target: i === 1 ? 3 : 2 })
    act('confirmTurn')
    act('next')
  }
  act('next') // enter the first defence from the full table
  act('next')
  act('next')
  for (let i = 0; i < 2; i++) {
    await guest.locator('.phase').getByText('Час на рішення').waitFor()
    act('next')
    const current = guest.locator('.vote-current b')
    await current.filter({ hasText: 'Голосуємо за №3' }).waitFor()
    for (const voter of [2, 5]) sockets[voter].emit('act', { type: 'pick', target: 3 })
    await guest.locator('[data-seat="3"].ballot-now.can-pick').click()
    await guest.getByText('Ваш голос за №3 зараховано').waitFor()
    if (!i) await shot(guest, 'by-turn')
    await current.filter({ hasText: 'Голосуємо за №2' }).waitFor()
    assert.equal(await guest.locator('.can-pick').count(), 0)
    await guest
      .locator('.results')
      .getByText(i ? 'Повторна нічия' : 'Однаково голосів', { exact: false })
      .waitFor()
    if (!i) {
      act('next')
      act('next')
    }
  }
  host.disconnect()
  const panel = await browser.newPage({ viewport: { width: 1440, height: 900 } })
  await panel.goto(links.host)
  await panel.getByRole('button', { name: 'Закрити', exact: true }).click()
  await panel.getByLabel('Закрити результати').click()
  await panel.locator('[data-seat="2"].can-pick').click()
  await panel.locator('[data-seat="2"].targeted').waitFor()
  await shot(panel, 'tie-break')
  await panel.getByRole('button', { name: 'Підтвердити вибір №2', exact: true }).click()
  await guest.locator('.vote-sheet h2').filter({ hasText: 'Вибуває №2' }).waitFor()
  await panel.getByLabel('Закрити результати').click()
  await panel.getByRole('button', { name: 'Прощальна промова №2' }).click()
  await guest.locator('[data-seat="2"].speaker').waitFor()
  await guest.locator('.vote-sheet').waitFor({ state: 'hidden' })
  await panel.getByRole('button', { name: 'Виключити №2', exact: true }).click()
  await guest.locator('[data-seat="2"] .farewell').waitFor()
  guest.once('dialog', (d) => d.accept())
  await guest.getByTitle('Вийти з кімнати').click()
  await guest.getByText('Ви вийшли з кімнати').waitFor()
  await panel.locator('[data-seat="1"] .farewell').getByText('Вийшов з гри').waitFor()
  await shot(panel, 'left-room')
  assert.deepEqual(warnings, [])
  console.log('One vote across sequential windows, double tie, tie-break by host and voluntary exit OK')
} finally {
  for (const s of sockets) s.disconnect()
  await browser.close()
}
