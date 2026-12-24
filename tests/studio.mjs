import { chromium } from '@playwright/test'
import { io } from 'socket.io-client'
import assert from 'node:assert/strict'
const base = process.env.BASE_URL || 'http://127.0.0.1:3000'
const headers = { 'x-mafia': 'setup', 'content-type': 'application/json' }
const { settings } = await (await fetch(base + '/api/setup', { headers })).json()
const browser = await chromium.launch({
  executablePath: process.env.CHROME || undefined,
  args: [
    '--use-fake-device-for-media-stream',
    '--use-fake-ui-for-media-stream',
    '--autoplay-policy=no-user-gesture-required',
  ],
})
const sockets = [],
  errors = []
async function open(url, width = 1366, height = 840) {
  const p = await browser.newPage({ viewport: { width, height } })
  p.setDefaultTimeout(70000)
  p.on('pageerror', (err) => errors.push(err.message))
  await p.goto(url)
  return p
}
const shot = async (p, key) => {
  if (process.env.SHOTS) {
    await p.waitForTimeout(750)
    await p.screenshot({ path: process.env.SHOTS + '/' + key + '.png' })
  }
}
const create = async (theme) =>
  (
    await fetch(base + '/api/create', {
      headers,
      method: 'POST',
      body: JSON.stringify({ ...settings, restore: true, seats: 8, theme }),
    })
  ).json()
const bot = async (id, name) => {
  const socket = io(base, { transports: ['websocket'], forceNew: true })
  sockets.push(socket)
  const reply = await socket.timeout(15000).emitWithAck('join', { user: 'play', token: '', id, name })
  assert.ok(reply.ticket)
  return socket
}
const close = (p) => p.getByRole('button', { name: 'Закрити', exact: true }).click()
try {
  const links = await create('deco')
  const guest = await open(links.play, 390, 850)
  await guest.getByPlaceholder('Введіть ім’я').fill('Анна')
  await guest.locator('.mirror video').waitFor()
  await guest.getByText('Кадрування й віддзеркалення').click()
  await guest.getByLabel('Віддзеркалити відео').check()
  const zoom = guest.getByLabel('Масштаб')
  const progress = (input) => input.evaluate((el) => getComputedStyle(el).getPropertyValue('--volume'))
  assert.equal(await progress(zoom), '0%')
  await zoom.fill('200')
  assert.equal(await progress(zoom), '100%')
  await zoom.fill('125')
  assert.equal(await progress(zoom), '25%')
  assert.equal(await zoom.evaluate((el) => getComputedStyle(el).getPropertyValue('--unity')), '100%')
  await guest.getByLabel('Обробка голосу').selectOption('deep')
  await guest.getByText(/DeepFilterNet3 активний|DeepFilterNet3 недоступний/).waitFor()
  console.log('Voice processor:', await guest.locator('small[role="status"]').innerText())
  await shot(guest, 'deep-voice')
  await guest.getByLabel('Обробка голосу').selectOption('browser')
  for (const label of ['Камера', 'Мікрофон'])
    await guest.getByRole('button', { name: label, exact: true }).click()
  await guest.getByText('Сісти за стіл').click()
  await guest.locator('[data-seat="1"]').waitFor()
  const bots = []
  for (const name of ['Лев', 'Віра', 'Софія', 'Микола', 'Іван', 'Остап'])
    bots.push(await bot(links.id, name))
  const panel = await open(links.host, 1440, 920)
  await close(panel)
  const hoverFrame = async (selector) => {
    const tile = panel.locator(selector).first()
    await tile.hover()
    assert.equal(await tile.evaluate((el) => getComputedStyle(el, '::after').outlineOffset), '-3px')
  }
  await panel.locator('.tile.presenter').hover()
  assert.equal(
    await panel
      .locator('.tile.presenter')
      .evaluate((el) => getComputedStyle(el, '::after').outlineStyle),
    'none',
  )
  await hoverFrame('.tile.vacant')
  await shot(panel, 'director')
  assert.equal(await panel.locator('.phase').innerText(), 'Лобі')
  await panel.getByText('Відновити партію').click()
  await panel.getByLabel('День', { exact: true }).fill('4')
  await panel.getByLabel('День', { exact: true }).blur()
  for (const [i, r] of ['sheriff', 'don', 'civil', 'escort', 'doctor', 'mafia', 'maniac'].entries())
    await panel.locator('.restore-row').nth(i).locator('select').nth(1).selectOption(r)
  await panel.getByLabel('Статус Віра').selectOption('ELIMINATED_NIGHT')
  await panel.getByLabel('Перший промовець').selectOption('2')
  await shot(panel, 'restore')
  panel.once('dialog', (d) => d.accept())
  await panel.getByText('Підтвердити відновлення').click()
  await panel.getByText('День 4').waitFor()
  await guest.locator('.departed .farewell').waitFor()
  await hoverFrame('.tile.departed')
  await hoverFrame('.tile.editable:not(.departed)')
  await guest.getByRole('button', { name: 'Мітка №2' }).click()
  await guest.getByRole('button', { name: 'Позначити №2 · Сірий гравець' }).click()
  await shot(guest, 'table-phone')
  await guest.getByTitle('Нотатник').click()
  const journal = guest.locator('.journal')
  for (const i of [2, 6]) await journal.getByText('№' + i, { exact: true }).click()
  await journal.locator('textarea').fill('Захищають одне одного')
  await journal.getByText('Записати · День 4').click()
  await close(guest)
  await guest.getByTitle('Нотатник').click()
  await journal.getByText('Захищають одне одного').waitFor()
  await shot(guest, 'notes')
  await close(guest)
  await guest.getByTitle('Заявити').click()
  await guest.locator('.phase').click()
  assert.equal(await guest.locator('.claims').count(), 0)
  await guest.getByTitle('Заявити').click()
  await guest.locator('.claims strong').filter({ hasText: 'Заявити' }).waitFor()
  await guest.getByText('Натисніть для заяви про себе або оберіть номери інших. Бачать усі.').waitFor()
  assert.equal(await guest.locator('.claims .emotion').count(), 10)
  for (const i of [2, 6])
    await guest
      .locator('.claims')
      .getByText('№' + i, { exact: true })
      .click()
  await shot(guest, 'claims')
  const centered = await guest.getByLabel('Закрити реакції').evaluate((button) => {
    const box = button.getBoundingClientRect(),
      icon = button.querySelector('svg').getBoundingClientRect()
    return (
      Math.abs(icon.x + icon.width / 2 - box.x - box.width / 2) < 1 &&
      Math.abs(icon.y + icon.height / 2 - box.y - box.height / 2) < 1
    )
  })
  assert.ok(centered)
  await guest.locator('.claim-items').getByText('Мафія', { exact: true }).click()
  await panel.locator('.bubble').filter({ hasText: '№2 №6' }).waitFor()
  await shot(panel, 'bluff')
  await guest.getByTitle('Довідник ролей').click()
  assert.equal(await guest.locator('.handbook > div').count(), 7)
  await shot(guest, 'guide')
  await close(guest)
  await guest.getByTitle('Перевірити з’єднання', { exact: true }).click()
  await guest.getByText(/Кімната й LiveKit доступні/).waitFor()
  await guest.close()
  const obs = await open(links.broadcast, 1536, 864)
  await obs.locator('.air-header').waitFor()
  assert.equal(await obs.locator('.identity,.caption em').count(), 0)
  await shot(obs, 'obs-hidden')
  await panel.getByTitle('Налаштування').click()
  const music = panel.locator('#volume-music')
  assert.equal(await music.inputValue(), '5')
  const muteMusic = panel.locator('#volume-music + button')
  await muteMusic.click()
  assert.equal(await music.inputValue(), '0')
  await muteMusic.click()
  assert.equal(await music.inputValue(), '5')
  for (const n of [0, 100]) {
    await music.fill(String(n))
    assert.equal(
      await music.evaluate((el) => getComputedStyle(el).getPropertyValue('--volume')),
      n + '%',
    )
  }
  await panel.locator('#volume-0').fill('135')
  await panel.locator('#volume-sfx').fill('0')
  assert.ok(
    await panel
      .locator('#volume-0')
      .evaluate((el) => getComputedStyle(el).backgroundImage.includes('linear-gradient')),
  )
  if (process.env.SHOTS)
    await panel.locator('.sound-mixer').screenshot({ path: process.env.SHOTS + '/sound-levels.png' })
  await panel.getByText('OBS · ролі вдень').click()
  await obs.waitForFunction(() => document.querySelectorAll('.identity .caption .art').length === 7)
  const colors = await obs.locator('.tile.identity').evaluateAll((tiles) =>
    tiles.map((el) => {
      const chip = el.querySelector('.caption em')
      return [
        el.dataset.role,
        getComputedStyle(el, '::after').boxShadow,
        getComputedStyle(chip).color,
        getComputedStyle(chip.querySelector('.role-icon')).color,
      ]
    }),
  )
  assert.equal(new Set(colors.map((x) => x[2])).size, 7)
  for (const [role, edge, chip, icon] of colors) {
    assert.ok(edge.includes(chip), role + ' ' + edge + ' / ' + chip)
    assert.equal(icon, chip)
  }
  await shot(obs, 'obs-roles')
  await close(panel)
  await panel.getByTitle('Увімкнути музику для всіх').click()
  await panel.getByTitle('Вимкнути музику для всіх').click()
  await panel.getByTitle('Увімкнути музику для всіх').waitFor()
  await panel.getByText('Надати слово гравцю №2').click()
  await panel.locator('.phase').getByText('Промова гравця №2', { exact: true }).waitFor()
  assert.deepEqual(errors, [])
  console.log(
    'Manual restoration, notes, multi-target claims, role book, diagnostics, broadcast modes, music and speaker order OK',
  )
} finally {
  for (const s of sockets) s.disconnect()
  await browser.close()
}
