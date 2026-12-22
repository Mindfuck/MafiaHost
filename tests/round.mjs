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
const close = (p) => p.getByRole('button', { name: 'Закрити', exact: true }).click()
const room = {
  ...settings,
  seats: 5,
  voteSeconds: 8,
  sequential: false,
  effects: false,
  dayMode: 'AUTO',
  peaceful: true,
  mustNominate: true,
  speech: 90,
  roles: { don: 1, mafia: 0, sheriff: 1, doctor: 0, escort: 0, maniac: 0 },
}
const links = await (
  await fetch(base + '/api/create', { headers, method: 'POST', body: JSON.stringify(room) })
).json()
async function join(name) {
  const socket = io(base, { transports: ['websocket'], forceNew: true })
  sockets.push(socket)
  const reply = await socket
    .timeout(15000)
    .emitWithAck('join', { user: 'play', token: '', id: links.id, name })
  assert.ok(reply.ticket)
  return socket
}
async function fits(page) {
  const overflow = await page.evaluate(() =>
    Array.from(document.querySelectorAll('button, .select-field, .modal, .table, .box'))
      .filter(
        (el) =>
          el.clientWidth &&
          (el.scrollWidth > el.clientWidth + 2 ||
            (el.matches('button,.select-field') && el.scrollHeight > el.clientHeight + 2)),
      )
      .map((el) => [
        el.className,
        el.innerText.slice(0, 30),
        el.scrollWidth,
        el.clientWidth,
        el.scrollHeight,
        el.clientHeight,
      ]),
  )
  assert.deepEqual(overflow, [])
}
try {
  const a = await join('Марко')
  const guest = await open(links.play, 360, 780)
  await guest.getByPlaceholder('Введіть ім’я').fill('Віра')
  await guest.locator('.mirror video').waitFor()
  await guest.getByRole('button', { name: 'Камера', exact: true }).click()
  await shot(guest, 'prejoin-narrow')
  await fits(guest)
  await guest.getByText('Сісти за стіл').click()
  await guest.locator('[data-seat="2"]').waitFor()
  const c = await join('Марта')
  const d = await join('Данило')
  await join('ДовжелезнеІм’яБезПробілу')
  const panel = await open(links.host, 1440, 900)
  await close(panel)
  assert.equal(await guest.getByTitle('Нотатник').count(), 0)
  assert.equal(await guest.locator('.my-mark').count(), 0)
  assert.match(await panel.title(), /Ведучий/)
  assert.match(await guest.title(), /Гравець/)
  await panel.setViewportSize({ width: 320, height: 760 })
  await panel.getByTitle('Налаштування', { exact: true }).click()
  await panel.getByLabel('Нічні рішення').selectOption('HOST_ASSISTED')
  await panel.getByLabel('Стрімер в OBS').selectOption('5')
  await panel
    .locator('.select-field > span')
    .filter({ hasText: /Довжелезне/ })
    .waitFor()
  await fits(panel)
  const toggles = panel.locator('.rule-toggle')
  assert.equal(await toggles.count(), 4)
  for (const toggle of await toggles.all()) {
    for (let i = 0; i < 2; i++) {
      await toggle.click()
      assert.ok(
        await toggle.evaluate(
          (el) => el.clientWidth > 200 && el.scrollHeight <= el.clientHeight + 2 && el.clientHeight < 95,
        ),
      )
    }
  }
  await shot(panel, 'settings-320')
  await close(panel)
  await panel.setViewportSize({ width: 1440, height: 900 })
  await panel.getByText('Роздати ролі автоматично').click()
  await guest.locator('.phase').getByText('Роздача ролей').waitFor()
  assert.equal(await guest.locator('.role-badge').count(), 0)
  await shot(panel, 'draft')
  const don = panel.locator('.tile:has(em[data-role="don"])')
  const from = Number(await don.getAttribute('data-seat'))
  const dest = from === 5 ? 1 : 5
  await don.dragTo(panel.locator('[data-seat="' + dest + '"]'))
  await panel.locator('[data-seat="' + dest + '"] em[data-role="don"]').waitFor()
  assert.equal(await guest.locator('.role-badge').count(), 0)
  await panel.locator('[data-seat="1"]').click({ button: 'right' })
  await panel.getByLabel('Обміняти карти').selectOption('2')
  await panel.getByText(/Перша ніч/).click()
  await panel.locator('.phase').getByText('Місто засинає').waitFor()
  assert.equal(await panel.locator('.active-turn,.options').count(), 0)
  await panel.getByText('Почати знайомство', { exact: true }).click()
  await panel.getByText(/Далі → Знайомство з мафією/).click()
  await panel.getByText(/Далі → Знайомство з шерифом/).click()
  await panel.getByText('Почати день').click()
  await guest.locator('.morning-report').getByText('Ніч минула без втрат').waitFor()
  await shot(guest, 'peace-phone')
  const obs = await open(links.broadcast, 1920, 1080)
  await obs.locator('.air-header').waitFor()
  await panel.getByText('Балаган · 60 с').click()
  await guest.locator('.phase').getByText('Балаган').waitFor()
  await Promise.all(
    [guest, panel, obs].map((p) =>
      p.locator('.buzz-announcement').getByText('Ведучий надав час на балаган').waitFor(),
    ),
  )
  await shot(obs, 'obs-buzz')
  await guest.getByRole('button', { name: 'Мітка №1' }).click()
  await shot(guest, 'marks')
  assert.ok(
    await guest
      .locator('.mark-options')
      .evaluate((grid) =>
        Array.from(grid.querySelectorAll('button')).every(
          (b) => b.clientWidth > grid.clientWidth * 0.4 && b.clientHeight <= 64,
        ),
      ),
    'The mobile mark picker must leave space for text next to each icon',
  )
  await guest.locator('.cover').click({ position: { x: 3, y: 3 } })
  await guest.getByRole('button', { name: 'Мітка №1' }).click()
  await guest.getByRole('button', { name: 'Позначити №1 · Сірий гравець' }).click()
  await guest.getByTitle('Нотатник').click()
  await guest.locator('.journal textarea').fill('Мої спостереження')
  await guest.getByText(/Записати ·/).click()
  await close(guest)
  await panel.getByText('Надати слово гравцю №1').click()
  const mic = guest.getByTitle('Мікрофон', { exact: true })
  await guest.locator('.controls button[title="Мікрофон"]:disabled').waitFor()
  await panel.getByTitle('Дати слово · №2').click()
  await guest.locator('.phase').getByText('Слово надано №2').waitFor()
  assert.equal(await mic.isEnabled(), true)
  await panel.locator('.phase').getByText('Промова гравця №1', { exact: true }).waitFor()
  // The other guests are socket-only, so any remote sound here is the invited guest.
  await panel.waitForFunction(() =>
    [...document.querySelectorAll('.table > audio')].some((el) => el.srcObject?.active && !el.paused),
  )
  await shot(panel, 'interjection')
  await panel.getByText('Дати слово всім').click()
  await guest.getByText('Вільна розмова').waitFor()
  await panel.getByText('Лише промовець').click()
  await guest.locator('.controls button[title="Мікрофон"]:disabled').waitFor()
  await panel.waitForFunction(() =>
    [...document.querySelectorAll('.table > audio')].every((el) => !el.srcObject?.active),
  )
  for (const seat of [4, 3]) {
    await panel.locator('[data-seat="' + seat + '"]').click()
    await panel.locator('[data-seat="' + seat + '"] .badge').waitFor()
  }
  assert.equal(await panel.locator('.draft-badge').count(), 1)
  assert.equal(await panel.locator('.cancel-nomination').count(), 0)
  await panel.getByText('Підтвердити виставлення №3').click()
  await panel.getByText('Надати слово гравцю №2').click()
  await obs.locator('[data-seat="3"] .suspicion').filter({ hasText: '№1' }).waitFor()
  await guest.locator('[data-seat="3"]').click()
  await guest.getByText(/№3 уже виставляли/).waitFor()
  assert.equal(
    await guest.locator('.options').getByText('3', { exact: true }).getAttribute('aria-disabled'),
    'true',
  )
  await guest.locator('.options').getByText('5', { exact: true }).click()
  await panel.locator('[data-seat="5"] .draft-badge').waitFor()
  await guest.locator('[data-seat="4"]').click()
  await panel.locator('[data-seat="4"] .draft-badge').waitFor()
  assert.equal(await panel.locator('.draft-badge').count(), 1)
  await shot(guest, 'nomination-phone')
  await guest.getByText('Скасувати виставлення').click()
  await panel.getByText('№2 нікого не виставляє.').waitFor()
  assert.equal(await panel.locator('.draft-badge').count(), 0)
  await guest.locator('.options').getByText('4', { exact: true }).click()
  await panel.getByText('Підтвердити виставлення №4').click()
  await panel.getByText('Надати слово гравцю №3').click()
  await panel.locator('[data-seat="4"] .badge').filter({ hasText: '№2' }).waitFor()
  panel.once('dialog', (d) => d.dismiss())
  await panel.locator('[data-seat="4"] .suspicion').click()
  await panel.locator('[data-seat="4"] .suspicion').waitFor()
  for (const title of ['Надати слово гравцю №4', 'Надати слово гравцю №5', 'Завершити промови']) {
    await panel.getByText('Підтвердити без виставлення').click()
    await panel.getByRole('button', { name: title, exact: true }).click()
  }
  await obs.locator('.stage:not(.focus)').waitFor()
  await shot(panel, 'before-defense')
  await panel.getByRole('button', { name: 'Самозахист гравця №3' }).click()
  await panel.getByRole('button', { name: 'Самозахист гравця №4' }).click()
  await panel.getByText('Перейти до рішення').click()
  await guest.locator('.verdict').getByText('Без вибору → №4').waitFor()
  assert.equal(await guest.locator('.options').count(), 0)
  await shot(guest, 'before-vote')
  await panel.getByText('Почати голосування · 8 с').click()
  await guest.locator('.stage [data-seat="3"].can-pick').click()
  a.emit('act', { type: 'pick', target: 3 })
  c.emit('act', { type: 'pick', target: 4 })
  d.emit('act', { type: 'pick', target: 3 })
  await panel.locator('.ballot').getByText('Проголосували 4/5').waitFor()
  await guest.locator('.ballot').getByText('Проголосували 4/5').waitFor()
  await shot(panel, 'voting')
  await shot(guest, 'voting-phone')
  await fits(panel)
  await fits(guest)
  await panel.locator('.results').getByText('авто', { exact: true }).waitFor()
  await guest.locator('.results').getByText('Проголосували 5/5').waitFor()
  for (const page of [panel, guest, obs]) {
    await page.locator('.vote-sheet').waitFor()
    const aligned = await page.evaluate(() => {
      const sheet = document.querySelector('.vote-sheet').getBoundingClientRect()
      const count = document.querySelector('.vote-sheet .ballot-pair b')
      const cell = count.getBoundingClientRect()
      const range = document.createRange()
      range.selectNodeContents(count)
      const text = range.getBoundingClientRect()
      return (
        Math.abs(sheet.x + sheet.width / 2 - innerWidth / 2) < 2 &&
        Math.abs(sheet.y + sheet.height / 2 - innerHeight / 2) < 2 &&
        Math.abs(text.x + text.width / 2 - cell.x - cell.width / 2) < 2
      )
    })
    assert.ok(aligned)
  }
  await shot(obs, 'obs-results')
  await shot(panel, 'results')
  await shot(guest, 'results-phone')
  assert.equal(await panel.locator('[data-seat="3"] .farewell').count(), 0)
  await panel.getByText('Повернутись до столу').click()
  await obs.locator('.result-cover').waitFor({ state: 'hidden' })
  assert.equal(await obs.locator('.reopen-result').count(), 0)
  await panel.locator('.reopen-result').click()
  await obs.locator('.result-cover').waitFor()
  await panel.getByLabel('Закрити результати').click()
  await obs.locator('.result-cover').waitFor({ state: 'hidden' })
  await guest.getByText('Повернутись до столу', { exact: true }).click()
  await guest.locator('.reopen-result').click()
  await guest.keyboard.press('Escape')
  await panel.getByRole('button', { name: 'Прощальна промова №3' }).click()
  for (const view of [panel, guest, obs]) {
    await view.locator('.speaker[data-seat="3"]').waitFor()
    assert.equal(await view.locator('[data-seat="3"] .farewell').count(), 0)
  }
  await guest.locator('.phase').getByText('Прощальна промова №3').waitFor()
  await panel.setViewportSize({ width: 360, height: 780 })
  // A low tile with both a suspicion and a vote count used to put the interjection
  // button over the player's role. Wait for the matrix to settle after resizing.
  await panel.waitForFunction(() => {
    const buttons = [...document.querySelectorAll('.tile .interject')]
    return (
      buttons.some((button) => button.closest('.tile').clientHeight <= 145) &&
      buttons.every((button) => {
        const tile = button.closest('.tile')
        const rect = button.getBoundingClientRect()
        return (
          rect.bottom <= tile.querySelector('.caption').getBoundingClientRect().top + 1 &&
          rect.left >= tile.querySelector('.seat-name').getBoundingClientRect().right - 1 &&
          (tile.clientHeight > 145 ||
            Math.abs(rect.y - button.nextElementSibling.getBoundingClientRect().y) < 1)
        )
      })
    )
  })
  await shot(panel, 'farewell-host-phone')
  await panel.setViewportSize({ width: 1440, height: 900 })
  await shot(guest, 'farewell-phone')
  await panel.getByRole('button', { name: 'Виключити №3', exact: true }).click()
  await panel.locator('[data-seat="3"] .farewell').waitFor()
  await guest.locator('[data-seat="3"] .farewell').waitFor()
  const scenes = await panel.locator('[data-seat="3"] .farewell').evaluate((el) => {
    const copy = el.cloneNode()
    el.parentElement.append(copy)
    const backgrounds = [
      'ELIMINATED_VOTE',
      'ELIMINATED_NIGHT',
      'DEAD',
      'ELIMINATED_DISCONNECT',
      'ELIMINATED_FOULS',
    ].map((cause) => {
      copy.dataset.cause = cause
      return getComputedStyle(copy).backgroundImage
    })
    copy.remove()
    return backgrounds
  })
  assert.equal(new Set(scenes).size, 5)
  const ended = await panel.locator('.victor').count()
  if (ended) await guest.locator('.victor').getByText('Показати стіл').click()
  await guest.getByTitle('Хто за кого голосував').click()
  await guest.locator('.ballot-history').getByText('авто', { exact: true }).waitFor()
  const row = guest.locator('.ballot-history .ballot-pair').first()
  assert.match(await row.innerText(), /Марко[\s\S]*Віра[\s\S]*Данило[\s\S]*Марта/)
  await fits(guest)
  await shot(guest, 'history')
  await close(guest)
  if (!ended) {
    await panel.getByTitle('Налаштування', { exact: true }).click()
    await panel.getByLabel('Визначити переможця').selectOption('Нічия')
  }
  await panel.locator('.victor').waitFor()
  await shot(panel, 'final')
  await obs.locator('.victor').waitFor()
  assert.equal(
    await obs.locator('.victor h1').textContent(),
    await panel.locator('.victor h1').textContent(),
  )
  await panel.keyboard.press('Escape')
  await panel.locator('.victor').waitFor()
  for (const view of [panel, guest, obs]) {
    await view.locator('[data-seat="3"] .farewell').waitFor()
    assert.equal(await view.locator('.final-seat').count(), 0)
  }
  await panel.getByText('До обговорення').click()
  await obs.locator('.victor').waitFor({ state: 'hidden' })
  await guest.locator('.victor').waitFor({ state: 'hidden' })
  await panel.getByText('Нова гра', { exact: true }).waitFor()
  await shot(panel, 'host-finale')
  await guest.getByTitle('Камера', { exact: true }).click()
  await obs.locator('[data-seat="2"] video[data-playing]').waitFor()
  await shot(obs, 'obs-finale')
  await panel.getByText('Підсумки гри', { exact: true }).click()
  await panel.locator('.recap-vote meter').first().waitFor()
  assert.equal(
    await panel
      .locator('.summary')
      .getByText(/Знайомство/)
      .count(),
    0,
  )
  await shot(panel, 'recap')
  await obs.locator('[data-seat="3"] .final-status').getByText('Заголосований').waitFor()
  assert.equal(await obs.locator('.final-seat .caption em[data-role]').count(), 5)
  assert.equal(await obs.locator('.final-status[data-status="ALIVE"]').count(), 4)
  assert.equal(await obs.locator('.air-stats,.victor').count(), 0)
  assert.equal(await guest.locator('.obs-stats-toggle').count(), 0)
  assert.ok(
    await panel
      .locator('.obs-stats-toggle')
      .evaluate((el) => el.offsetWidth > 140 && el.offsetHeight < 72),
  )
  await panel.getByText('Показати статистику в OBS').click()
  await obs.locator('.air-stats').waitFor()
  assert.equal(await guest.locator('.air-stats').count(), 0)
  assert.equal(await panel.locator('.recap-vote').count(), 1)
  for (const [device, n] of [
    [panel, 2],
    [guest, 3],
  ]) {
    await device.locator('.vote-mvp').click()
    if (device === guest) assert.ok(await guest.getByLabel('MVP · №2').isDisabled())
    await device.getByLabel('MVP · №' + n).click()
    await fits(device)
    if (device === guest) await shot(guest, 'mvp-vote-phone')
    await device.getByText('Проголосувати за №' + n, { exact: true }).click()
    await device
      .locator('.mvp-ballot')
      .getByText(/Ваш голос/)
      .waitFor()
    await close(device)
  }
  for (const socket of sockets) socket.emit('act', { type: 'mvp', value: 1, target: 2 })
  for (const device of [obs, panel, guest])
    await device.locator('.mvp-result').getByText('№2 · Віра').waitFor()
  await shot(obs, 'mvp-obs')
  await shot(guest, 'mvp-phone')
  await obs.locator('.mvp-result').waitFor({ state: 'hidden' })
  await obs.locator('.air-stats li').filter({ hasText: 'Віра' }).getByText('MVP').waitFor()
  await shot(obs, 'stats')
  await panel.getByText('Сховати статистику в OBS').click()
  await obs.locator('.air-stats').waitFor({ state: 'detached' })
  await obs.close()
  await panel.getByText('Показати стіл').click()
  assert.equal(
    await panel
      .locator('.final-seat :is(.turn-tag,.badge,.visits,.my-mark,.quick-media,.cast-vote)')
      .count(),
    0,
  )
  await panel.locator('[data-seat="3"] .final-status').waitFor()
  for (const [seat, value] of [
    [1, 'ELIMINATED_NIGHT'],
    [2, 'DEAD'],
    [4, 'ELIMINATED_DISCONNECT'],
    [5, 'ELIMINATED_FOULS'],
  ]) {
    await panel.locator('[data-seat="' + seat + '"]').click({ button: 'right' })
    await panel.getByLabel('Статус').selectOption(value)
    await panel
      .locator('[data-seat="' + seat + '"] .final-status[data-status="' + value + '"]')
      .waitFor()
    await close(panel)
  }
  assert.equal(await panel.locator('.farewell').count(), 0)
  assert.equal(await panel.locator('.final-portrait .art').count(), 5)
  assert.equal(
    new Set(
      await panel.locator('.final-status').evaluateAll((nodes) => nodes.map((n) => n.dataset.status)),
    ).size,
    5,
  )
  await shot(panel, 'departures')
  await shot(guest, 'departures-phone')
  await panel.getByText('Нова гра', { exact: true }).click()
  await panel.getByText('Залишити підсумки').click()
  await panel.getByText('Нова гра', { exact: true }).click()
  await panel.getByText('Відкрити чисте лобі').click()
  await panel.locator('.phase').getByText('Лобі').waitFor()
  await guest.locator('.phase').getByText('Лобі').waitFor()
  assert.equal(await panel.locator('[data-seat]').count(), 6)
  assert.equal(await guest.locator('[data-seat="2"] .caption b').innerText(), 'Віра')
  const keys = await guest.evaluate(() => Object.keys(localStorage))
  assert.ok(!keys.some((k) => /^(role-notes|notebook)-/.test(k)))
  assert.ok(keys.includes('devices-play-' + links.id))
  assert.ok(keys.includes('seat-' + links.id))
  assert.equal(await guest.locator('.role-badge').count(), 0)
  assert.equal(await panel.getByTitle('Хто за кого голосував').count(), 0)
  assert.deepEqual(errors, [])
  console.log(
    'Timed free discussion, speech overrides, public ballots, clean lobby with seats intact OK',
  )
} finally {
  for (const s of sockets) s.disconnect()
  await browser.close()
}
