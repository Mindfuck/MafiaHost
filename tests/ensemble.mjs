import assert from 'node:assert/strict'
import { chromium } from '@playwright/test'
import { io } from 'socket.io-client'
const base = process.env.BASE_URL || 'http://127.0.0.1:3000'
const headers = { 'x-mafia': 'setup', 'content-type': 'application/json' }
const { settings } = await (await fetch(base + '/api/setup', { headers })).json()
const r = await fetch(base + '/api/create', {
  headers,
  method: 'POST',
  body: JSON.stringify({
    ...settings,
    seats: 15,
    restore: true,
    theme: 'newyear',
    cardLayout: 'standard',
    effects: true,
    spoilers: false,
    obsNight: true,
    music: false,
    nightMode: 'AUTO',
    mustNominate: false,
    obsHeight: 1080,
    obsBar: 'large',
  }),
})
assert.ok(r.ok)
const links = await r.json()
const sockets = [],
  warnings = [],
  errors = []
let sheriffToken
async function join(name, user = 'play') {
  const socket = io(base, { transports: ['websocket'], forceNew: true, reconnection: false })
  sockets.push(socket)
  socket.on('warning', (message) => warnings.push(message))
  const result = await socket.timeout(15000).emitWithAck('join', {
    id: links.id,
    name,
    user,
    token: user === 'play' ? '' : new URL(links[user]).hash.slice(1),
  })
  assert.ok(result.ticket, result.error)
  if (name === 'Андрій') sheriffToken = result.token
  return socket
}
const browser = await chromium.launch({
  executablePath: process.env.CHROME || undefined,
  args: ['--autoplay-policy=no-user-gesture-required'],
})
async function shot(page, name) {
  if (process.env.SHOTS) await page.screenshot({ path: process.env.SHOTS + '/' + name + '.png' })
}
try {
  const host = await join('', 'host')
  const act = (type, seat, value, target) => host.emit('act', { type, seat, value, target })
  const roles = [
    'don',
    'mafia',
    'sheriff',
    'escort',
    'maniac',
    'doctor',
    'mafia',
    ...Array(8).fill('civil'),
  ]
  const names = [
    'Остап',
    'Олена',
    'Андрій',
    'Аліна',
    'Дмитро',
    'Максим',
    'Марта',
    'Костянтин',
    'Олександра',
    'Роман',
    'Богдан',
    'Микола',
    'Соломія',
    'Леся',
    'Катерина',
  ]
  for (const name of names) await join(name)
  for (const [i, role] of roles.entries()) act('restoreRole', i + 1, role)
  act('restoreStatus', 7, 'ELIMINATED_VOTE')
  act('restoreStatus', 8, 'ELIMINATED_NIGHT')
  act('restoreStatus', 9, 'ELIMINATED_FOULS')
  act('restoreStatus', 10, 'ELIMINATED_DISCONNECT')
  act('restoreStart', undefined, 'MAFIA')
  act('next')
  const air = await join('', 'broadcast')
  const received = []
  for (const [i, s] of sockets.entries()) s.on('reaction', () => received.push(i))
  const delivered = new Promise((resolve) => sockets[2].once('reaction', resolve))
  sockets[1].emit('act', { type: 'teamReact', value: '👎', targets: [3, 4] })
  const msg = await Promise.race([
    delivered,
    new Promise((_, reject) => setTimeout(() => reject(Error('No mafia reaction')), 15000).unref()),
  ])
  assert.equal(msg.privateTeam, true)
  assert.deepEqual(msg.targets, [3, 4])
  const denied = new Promise((resolve) => sockets[7].once('warning', resolve))
  sockets[7].emit('act', { type: 'teamReact', value: '👍' })
  assert.match(await denied, /живим/)
  assert.match(warnings.pop(), /живим/)
  air.disconnect()
  const page = await browser.newPage({ viewport: { width: 1920, height: 1080 } })
  page.on('pageerror', (e) => errors.push(e.message))
  await page.addInitScript(() => {
    const create = AudioContext.prototype.createMediaElementSource
    AudioContext.prototype.createMediaElementSource = function (el) {
      window.score = el
      return create.call(this, el)
    }
  })
  // The viewer and the Sheriff share a room but choose languages independently.
  const scene = new URL(links.broadcast)
  scene.searchParams.set('lang', 'en')
  await page.goto(scene.href)
  await page.locator('[data-seat="4"].active-turn').waitFor()
  await page.evaluate(() => document.fonts.ready)
  const stageBox = async () => page.locator('.stage').boundingBox()
  const stable = await stageBox()
  async function checkGrid() {
    assert.equal(await page.locator('.night-feed,.night-trace').count(), 0)
    assert.deepEqual(await stageBox(), stable)
  }
  assert.deepEqual(received.sort(), [1, 2])
  assert.equal(await page.locator('.tile.identity').count(), 15)
  assert.equal(await page.locator('.departed').count(), 4)
  assert.equal(await page.evaluate(() => !!window.score), false)
  act('music')
  await page.waitForFunction(
    () => window.score?.currentTime > 0 && window.score.src.endsWith('/jazzy-detective.mp3'),
  )
  act('pick', 4, undefined, 3)
  await page.locator('[data-seat="3"].proposed').waitFor()
  await page.locator('[data-seat="3"] .visits [data-action="ESCORT"][data-state="proposal"]').waitFor()
  act('accept', 4, undefined, 3)
  await page.locator('[data-seat="3"].targeted').waitFor()
  await shot(page, 'obs-escort')
  act('confirmTurn')
  await page.locator('.decision-flash').getByText('№4 → №3').waitFor()
  // Observe the whole announcement before moving on. Otherwise a fast runner can
  // issue the 15-seat setup and every night action in one rate-limit window.
  await page.locator('.decision-flash').waitFor({ state: 'hidden' })
  act('next')
  await page.locator('[data-seat="2"].active-turn').waitFor()
  sockets[1].emit('act', { type: 'pick', target: 2 })
  await page.locator('[data-seat="2"].targeted').waitFor()
  sockets[1].emit('act', { type: 'pick', target: 5 })
  sockets[2].emit('act', { type: 'pick', target: 5 })
  await page.locator('[data-seat="5"].targeted [data-action="MAFIA"]').waitFor()
  await page.locator('[data-seat="2"].targeted').waitFor({ state: 'hidden' })
  await checkGrid()
  await page.locator('[data-seat="3"] .visits [data-action="ESCORT"][data-state="confirmed"]').waitFor()
  assert.equal(await page.locator('[data-seat="2"] .visits').count(), 0)
  assert.equal(await page.locator('[data-seat="5"] .visits [data-action="MAFIA"]').count(), 1)
  await shot(page, 'obs-night')
  act('confirmTurn')
  await page.locator('.decision-flash').getByText('№1, №2 → №5').waitFor()
  await shot(page, 'confirmed')
  await page.locator('.decision-flash').waitFor({ state: 'hidden' })
  act('next')
  await page.locator('.air-header strong').filter({ hasText: 'Don’s investigation' }).waitFor()
  act('pick', 1, undefined, 3)
  act('accept', 1, undefined, 3)
  act('confirmTurn')
  await page.locator('.inspection strong').filter({ hasText: 'Sheriff' }).waitFor()
  await checkGrid()
  act('obsNight')
  await page.locator('.inspection').waitFor({ state: 'hidden' })
  assert.equal(
    await page
      .locator('.tile.identity,.active-turn,.turn-tag,.night-feed,.decision-flash,.night-trace,.visits')
      .count(),
    0,
  )
  await checkGrid()
  act('obsNight')
  await page.locator('.tile.identity').first().waitFor()
  sockets[3].disconnect()
  const sheriff = await browser.newPage({ viewport: { width: 390, height: 844 } })
  await sheriff.addInitScript(
    ([key, token]) => localStorage.setItem(key, token),
    ['seat-' + links.id, sheriffToken],
  )
  await sheriff.goto(links.play)
  await sheriff.getByRole('button', { name: 'Закрити', exact: true }).click()
  act('next')
  await page.locator('.air-header strong').filter({ hasText: 'Sheriff’s investigation' }).waitFor()
  await page.locator('[data-seat="3"] .visits [data-action=ESCORT][data-state=confirmed]').waitFor()
  await page.locator('[data-seat="3"].active-turn').waitFor()
  await sheriff.locator('.blocked-veil:not([data-settling]) .block-art .art').waitFor()
  await sheriff.locator('[data-seat="3"] .blocked-seat').waitFor()
  assert.equal(await sheriff.locator('.can-pick,.check-reveal').count(), 0)
  assert.equal(await page.locator('.blocked-veil').count(), 0)
  await sheriff.waitForTimeout(500)
  await shot(sheriff, 'blocked')
  // The two night actions, without a redundant block label, must adapt in both directions.
  const labels = await page.locator('[data-seat="3"].active-turn').evaluate(async (tile) => {
    await document.fonts.ready
    const row = tile.querySelector('.tile-flags')
    const original = tile.style.width
    const counts = []
    for (const width of [680, 120, 85, 680]) {
      tile.style.width = width + 'px'
      await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)))
      const marks = [...row.querySelectorAll('.turn-tag,.visits span')]
      const boxes = marks.map((el) => el.getBoundingClientRect())
      const fits = boxes.every(
        (box, i) =>
          box.right <= row.getBoundingClientRect().right + 1 &&
          (!i ||
            (box.left >= boxes[i - 1].right &&
              Math.abs(box.y + box.height / 2 - boxes[0].y - boxes[0].height / 2) < 1)),
      )
      counts.push([
        marks.length,
        [...row.querySelectorAll('b')].filter((b) => b.offsetWidth > 0).length,
        fits,
      ])
    }
    tile.style.width = original
    return counts
  })
  assert.deepEqual(labels, [
    [2, 2, true],
    [2, 0, true],
    [2, 0, true],
    [2, 2, true],
  ])
  for (const [actor, target, effect] of [
    [6, 5, 'shield'],
    [6, 5, 'search'],
    [5, 6, 'blade'],
  ]) {
    act('next')
    act('pick', actor, undefined, target)
    act('accept', actor, undefined, target)
    act('confirmTurn')
    await page.locator(`[data-seat="${target}"] canvas[data-effect="${effect}"]`).waitFor()
    if (effect === 'search') {
      await page.locator('.inspection strong').filter({ hasText: 'Serial Killer' }).waitFor()
      assert.equal(await page.locator('.table-fx').count(), 0)
      if (process.env.SHOTS) await page.waitForTimeout(550)
      await shot(page, 'doctor-check')
    }
  }
  await sheriff.locator('.blocked-veil').waitFor({ state: 'detached' })
  await sheriff.close()
  act('next')
  await page.locator('[data-seat="5"] [data-action="DOCTOR"][data-state=confirmed]').waitFor()
  await page.locator('[data-seat="5"] [data-action="DOCTOR_CHECK"][data-state=confirmed]').waitFor()
  await page.locator('.air-header strong').filter({ hasText: 'Night recap' }).waitFor()
  assert.equal(await page.locator('[data-seat="5"] .visits [data-action]').count(), 3)
  await checkGrid()
  for (const [phase, role] of Object.entries({
    DON: 'don',
    MAFIA: 'mafia',
    ESCORT: 'escort',
    DOCTOR: 'doctor',
    DOCTOR_CHECK: 'doctor',
    MANIAC: 'maniac',
  })) {
    const color = await page
      .locator('.tile[data-role=' + role + '] .caption em')
      .first()
      .evaluate((el) => getComputedStyle(el).color)
    const mark = page.locator('.visits [data-action=' + phase + ']')
    assert.equal(await mark.evaluate((el) => getComputedStyle(el).color), color, phase)
  }
  await shot(page, 'wake-actions')
  await page.evaluate(() => {
    window.exits = []
    window.fx = []
    new MutationObserver((records) => {
      for (const r of records)
        for (const n of r.addedNodes) if (n.dataset?.effect) window.fx.push(n.dataset.effect)
    }).observe(document.querySelector('[data-seat="6"]'), { childList: true })
    window.started = performance.now()
    document.addEventListener('animationstart', (e) => {
      if (e.animationName === 'depart') {
        window.delay = performance.now() - window.started
        window.exits.push(e.target.closest('[data-seat]').dataset.seat)
      }
    })
  })
  // Deliberately hold the animation past the old nine-second deadline.
  await page.addStyleTag({ content: '.table .morning-report:has(b) {animation-delay: 4s !important}' })
  act('next')
  await page.locator('.morning-report').getByText('№6 · Максим').waitFor()
  assert.equal(await page.locator('.morning-report b').count(), 1)
  await page.waitForFunction(() => {
    const report = document.querySelector('.morning-report')
    return report && +getComputedStyle(report).opacity > 0.8
  })
  assert.equal(await page.locator('.tile[data-impact]').count(), 0)
  await page.locator('.morning-report').getByText('Killed at night').waitFor()
  await shot(page, 'obs-dawn')
  await page.locator('.air-header strong').filter({ hasText: 'The city wakes up' }).waitFor()
  assert.equal(await page.locator('.obs.night').count(), 0)
  await page.waitForFunction(() => window.exits.length > 0)
  assert.deepEqual(await page.evaluate(() => window.exits), ['6'])
  assert.ok(await page.evaluate(() => window.delay >= 3350))
  assert.deepEqual(await page.evaluate(() => window.fx), ['shot', 'loss'])
  const stamp = page.locator('[data-seat="6"] [data-departing]')
  assert.match(await stamp.getAttribute('data-departing'), /№6 · Killed at night/)
  assert.equal(await stamp.evaluate((el) => getComputedStyle(el).animationName), 'depart')
  assert.equal(await page.locator('.tile.identity,.night-feed,.visits').count(), 0)
  await page.waitForFunction(
    () => window.score?.currentTime > 0 && window.score.src.endsWith('/mellow-cafe-vibe.mp3'),
  )
  act('music')
  await page.waitForFunction(() => window.score.paused)
  act('status', 6, 'DEAD')
  act('theme', undefined, 'halloween')
  act('next')
  act('next')
  await page.locator('.stage.packed .speaker').waitFor()
  await page.locator('.morning-report').waitFor({ state: 'hidden' })
  await page.locator('.announcement').waitFor({ state: 'hidden' })
  assert.deepEqual(await page.evaluate(() => window.exits), ['6'])
  const measured = await page.evaluate(() => {
    const stage = document.querySelector('.stage').getBoundingClientRect()
    const tiles = [...document.querySelectorAll('.tile')].map((t) => t.getBoundingClientRect())
    const quarter = (tiles[0].width * tiles[0].height) / (stage.width * stage.height)
    const fits = tiles.every(
      (t) => t.top >= stage.top - 1 && t.bottom <= stage.bottom + 1 && t.right <= stage.right + 1,
    )
    const clear = [...document.querySelectorAll('.departed')].every((t) => {
      const bounds = (s) => t.querySelector(s).getBoundingClientRect()
      return (
        bounds('.farewell strong').bottom <= bounds('.caption').top &&
        bounds('.topline').bottom <= bounds('.seal').top
      )
    })
    const ratios = tiles.every((t) => Math.abs(t.width / t.height - 4 / 3) < 0.002)
    const prominent = Math.abs(tiles[0].width - 2 * tiles[1].width) < 25 && quarter < 0.27
    return { quarter, fits, clear, ratios, prominent }
  })
  assert.ok(
    measured.ratios && measured.prominent && measured.fits && measured.clear,
    JSON.stringify(measured),
  )
  assert.equal(await page.locator('.tile').count(), 16)
  await shot(page, 'obs-quarter')
  assert.deepEqual(warnings, [])
  assert.deepEqual(errors, [])
  console.log(
    'Living mafia channel, OBS night actions, private checks, single exit and 15-player fixed ratio grid OK',
  )
} finally {
  for (const s of sockets) s.disconnect()
  await browser.close()
}
