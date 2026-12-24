import assert from 'node:assert/strict'
import { chromium } from '@playwright/test'
import { io } from 'socket.io-client'

const base = process.env.BASE_URL || 'http://127.0.0.1:3000'
const headers = { 'x-mafia': 'setup', 'content-type': 'application/json' }
const { settings } = await (await fetch(base + '/api/setup', { headers })).json()
const browser = await chromium.launch({
  executablePath: process.env.CHROME || undefined,
  args: [
    '--use-fake-device-for-media-stream',
    '--use-fake-ui-for-media-stream',
    '--autoplay-policy=no-user-gesture-required',
    '--disable-backgrounding-occluded-windows',
    '--disable-background-timer-throttling',
  ],
})
const errors = [],
  sockets = []
async function open(url, width = 1280, height = 800) {
  const p = await browser.newPage({ viewport: { width, height } })
  p.setDefaultTimeout(45000)
  p.on('pageerror', (e) => errors.push(e.message))
  await p.goto(url)
  return p
}
async function shot(p, name) {
  if (process.env.SHOTS)
    await p.screenshot({ path: process.env.SHOTS + '/' + name + '.png', fullPage: true })
}

async function geometry(p, w, h, bar) {
  await p.setViewportSize({ width: w, height: h })
  await p.locator('.obs[data-bar="' + bar + '"]').waitFor()
  await p.waitForFunction(
    () => Math.abs(document.querySelector('.obs')?.clientWidth - (innerWidth * 1080) / innerHeight) < 2,
  )
  const result = await p.evaluate(async () => {
    await document.fonts.ready
    await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)))
    const rect = (s) => document.querySelector(s).getBoundingClientRect()
    const stage = rect('.stage'),
      scene = rect('.obs'),
      matrix = rect('.matrix'),
      header = rect('.air-header')
    return {
      x: scene.x,
      y: scene.y,
      w: scene.width,
      h: scene.height,
      top: stage.top,
      bottom: innerHeight - stage.bottom,
      left: stage.left,
      right: innerWidth - stage.right,
      height: stage.height,
      grid: matrix.height,
      header: header.height,
    }
  })
  for (const [x, y] of [
    [result.x, 0],
    [result.y, 0],
    [result.w, w],
    [result.h, h],
    [result.grid, result.height],
    [result.left, result.right],
    [result.left, result.bottom],
  ])
    assert.ok(Math.abs(x - y) < 2, JSON.stringify(result))
  assert.ok(result.height > 0.87 * h && result.top >= result.header, JSON.stringify(result))
  return result
}
try {
  const setup = await open(base + '/setup')
  await setup.getByText('Підключено', { exact: true }).waitFor()
  await setup.getByText('Далі').click()
  const rules = setup.locator('summary').filter({ hasText: 'Правила, звук та оформлення' })
  await rules.click()
  const seconds = setup.getByLabel('Голосування, секунд')
  assert.equal(await seconds.inputValue(), String(settings.voteSeconds))
  await seconds.fill('0')
  await setup.getByText(/Вкажіть ціле число/).waitFor()
  await seconds.fill('5')
  await setup.getByLabel('Фонова музика', { exact: true }).waitFor()
  await setup.locator('.rule-option').filter({ hasText: 'Вибулі бачать' }).locator('button').hover()
  await setup.getByRole('tooltip').filter({ hasText: 'Живі гравці' }).waitFor()
  await shot(setup, 'rules')
  await rules.click()
  const video = setup.getByLabel('Якість відео')
  await video.selectOption('stream')
  const only = setup.getByLabel('1080p тільки для OBS')
  assert.equal(await only.isChecked(), true)
  await setup.getByText(/підвищує навантаження/).waitFor()
  await video.selectOption('ultra')
  await only.uncheck()
  await setup.getByText(/180 Мбіт/).waitFor()
  await setup.locator('summary').filter({ hasText: 'Тема та сцена OBS' }).click()
  await setup.getByLabel('Тема', { exact: true }).selectOption('lebiga')
  await setup.locator('.studio-preview img').evaluate(async (img) => img.decode())
  await setup.getByLabel('Тема', { exact: true }).selectOption('newyear')
  await setup.getByLabel('Роздільна здатність сцени OBS').selectOption('2160')
  await setup.getByLabel('Верхній бар OBS').selectOption('small')
  await setup.getByText(/Вищі роздільні здатності/).waitFor()
  await shot(setup, 'setup-obs')
  await setup.getByText('Створити кімнату').click()
  await setup.getByText(/Браузер → 3840 × 2160, 60 FPS/).waitFor()
  await setup.getByText('Допомога', { exact: true }).click()
  await setup
    .locator('.modal')
    .getByText(/задайте 3840 × 2160 і 60 FPS/)
    .waitFor()
  const close = () => setup.getByRole('button', { name: 'Закрити', exact: true }).click()
  await close()
  for (const [width, min] of [
    [1366, 400],
    [360, 250],
  ]) {
    await setup.setViewportSize({ width, height: 800 })
    for (let i = 0; i < 3; i++) {
      await setup.getByTitle('Показати QR-код').nth(i).click()
      const qr = setup.locator('.room-qr svg')
      const rect = await qr.boundingBox()
      assert.ok(
        rect.width >= min &&
          Math.abs(rect.width - rect.height) < 1 &&
          rect.x >= 0 &&
          rect.x + rect.width <= width,
      )
      await close()
    }
  }
  await setup.close()
  const room = {
    ...settings,
    peaceful: true,
    obsNight: true,
    spoilers: false,
    effects: false,
    seats: 6,
    roles: { don: 1, mafia: 0, sheriff: 1, doctor: 0, escort: 0, maniac: 0 },
    theme: 'newyear',
    quality: 'stream',
    obsOnly1080: true,
    obsBar: 'large',
    obsHeight: 1080,
  }
  const create = async (s) =>
    fetch(base + '/api/create', { method: 'POST', headers, body: JSON.stringify(s) })
  for (const invalid of [
    { voteSeconds: 0 },
    { voteSeconds: 121 },
    { voteSeconds: 1.5 },
    { sequential: 'yes' },
    { candidateSeconds: 2 },
    { candidateSeconds: 6 },
    { tiePolicy: 'random' },
    { obsBar: 'huge' },
    { obsHeight: 721 },
    { quality: '4k' },
    { obsOnly1080: 0 },
  ])
    assert.equal((await create({ ...room, ...invalid })).status, 400)
  const links = await (await create({ ...room, seats: 8, roles: { ...room.roles, mafia: 2 } })).json()
  async function join(name, user = 'play', target = links) {
    const s = io(base, { transports: ['websocket'], forceNew: true })
    sockets.push(s)
    const r = await s.timeout(15000).emitWithAck('join', {
      user,
      name,
      id: target.id,
      token: user === 'host' ? new URL(target.host).hash.slice(1) : '',
    })
    assert.ok(r.ticket)
    return s
  }
  const panel = await join('', 'host')
  const act = (type, value) => panel.emit('act', { type, value })
  for (const name of ['Віра', 'Максим', 'Іван', 'Остап', 'Анна', 'Софія', 'Тарас']) await join(name)
  const obs = await open(links.broadcast, 1920, 1080)
  await obs.locator('.obs .tile.vacant').first().waitFor()
  const sizes = []
  for (const bar of ['large', 'medium', 'small']) {
    act('obsBar', bar)
    sizes.push(await geometry(obs, 1920, 1080, bar))
    if (bar === 'large') await shot(obs, 'obs-winter')
  }
  assert.ok(sizes[0].height < sizes[1].height && sizes[1].height < sizes[2].height)
  act('theme', 'halloween')
  await obs.locator('[data-theme=halloween]').waitFor()
  for (const [w, h] of [
    [1280, 720],
    [1366, 768],
    [1600, 900],
    [2560, 1440],
    [3840, 2160],
  ]) {
    act('obsHeight', h)
    await obs.locator('[data-resolution="' + w + 'x' + h + '"]').waitFor()
    const r = await geometry(obs, w, h, 'small')
    assert.ok(Math.abs(r.header / h - sizes[2].header / 1080) < 0.003)
    if (h === 2160) await shot(obs, 'obs-halloween')
  }
  await obs.setViewportSize({ width: 1200, height: 900 })
  await obs.waitForFunction(
    () => Math.abs(document.querySelector('.obs').getBoundingClientRect().y - 112.5) < 2,
  )
  await obs.setViewportSize({ width: 1920, height: 1080 })
  act('theme', 'lebiga')
  await obs.locator('[data-theme=lebiga] .brand img').evaluate(async (img) => img.decode())
  assert.match(await obs.locator('.brand img').getAttribute('src'), /lebiga/)
  let donSeat
  for (const phase of [
    'Роздача ролей',
    'Місто засинає',
    'Знайомство з Доном',
    'Знайомство з мафією',
    'Знайомство з шерифом',
    'Обговорення',
    'Промова гравця №1',
  ]) {
    act('next')
    await obs.locator('.air-header strong').filter({ hasText: phase }).waitFor()
    if (phase === 'Місто засинає') {
      assert.equal(await obs.locator('.active-turn,.introduction,.night-feed').count(), 0)
      await obs.locator('.deal-reveal').waitFor()
      assert.equal(await obs.locator('.deal-reveal article').count(), 7)
      const atlas = await obs
        .locator('.deal-reveal .art')
        .first()
        .evaluate(async (el) => {
          const img = new Image()
          img.src = getComputedStyle(el).backgroundImage.split('"')[1]
          await img.decode()
          return img.src
        })
      assert.match(atlas, /lebiga\/roles.png/)
      await shot(obs, 'obs-dealt')
      await obs.locator('.deal-reveal').waitFor({ state: 'hidden' })
    } else if (phase.startsWith('Знайомство')) {
      if (phase.endsWith('Доном')) {
        donSeat = await obs.locator('.introduction .tile[data-role=don]').getAttribute('data-seat')
        await shot(obs, 'obs-meeting')
      }
      const mafia = phase.endsWith('мафією')
      if (mafia) {
        const team = obs.locator('.introduction .matrix').first()
        const seats = await team
          .locator('.active-turn[data-role=mafia]')
          .evaluateAll((els) => els.map((el) => el.dataset.seat))
        assert.equal(new Set(seats).size, 3)
        assert.ok(seats.includes(donSeat))
        const art = obs.locator('.introduction .role-portrait[data-role=mafia]')
        assert.equal(await art.locator('strong').innerText(), 'МАФІЯ')
        for (const [w, h] of [
          [1280, 720],
          [3840, 2160],
          [1920, 1080],
        ]) {
          await geometry(obs, w, h, 'small')
          const group = await team.boundingBox()
          const portrait = await art.boundingBox()
          const host = await obs.locator('.introduction .presenter').boundingBox()
          assert.ok(group.x + group.width < Math.min(portrait.x, host.x))
          assert.ok(portrait.y + portrait.height < host.y)
        }
        await shot(obs, 'obs-mafia')
        act('obsNight')
        await obs.locator('.introduction').waitFor({ state: 'hidden' })
        assert.equal(await obs.locator('.identity,.active-turn,.role-portrait').count(), 0)
        act('obsNight')
        await art.waitFor()
      }
      assert.equal(await obs.locator('.tile.identity').count(), mafia ? 3 : 1)
      assert.equal(await obs.locator('.introduction .tile').count(), mafia ? 4 : 2)
      assert.equal(await obs.locator('.introduction .presenter').count(), 1)
      assert.equal(await obs.locator('.introduction .role-portrait').count(), 1)
      assert.ok(await obs.locator('.active-turn').count())
    } else assert.equal(await obs.locator('.tile.identity').count(), 0)
  }
  await obs.locator('.stage.focus').waitFor()
  await geometry(obs, 1920, 1080, 'small')
  await shot(obs, 'obs-focus')
  // A browser source cannot scroll. Even fifteen long names and every
  // timeout going to the final nominee must fit inside one frame.
  const full = await (await create({ ...room, seats: 15, voteSeconds: 2, sequential: false })).json()
  const moderator = await join('', 'host', full)
  const command = (type, extra = {}) => moderator.emit('act', { type, ...extra })
  const table = []
  for (let i = 1; i <= 15; i++) table.push(await join('ДужеДовгеІм’яГравця' + i, 'play', full))
  await obs.goto(full.broadcast)
  await obs.locator('.air-header strong').filter({ hasText: 'Лобі' }).waitFor()
  command('manualDeal')
  command('give', { seat: 1, value: 'don' })
  await obs.locator('.deal-reveal [data-role="don"]').waitFor()
  assert.equal(await obs.locator('.deal-reveal article').count(), 1)
  command('dealRest')
  // This table has a lone Don. Do not advance past the day or expect a second introduction.
  for (const phase of ['Місто засинає', 'Знайомство з Доном', 'Знайомство з шерифом', 'Обговорення']) {
    command('next')
    await obs.locator('.air-header strong').filter({ hasText: phase }).waitFor()
  }
  assert.equal(await obs.locator('.deal-reveal').count(), 0)
  for (const [i, guest] of table.entries())
    guest.emit('act', { type: 'nominate', target: ((i + 1) % 15) + 1 })
  await obs.waitForFunction(() => document.querySelectorAll('.draft-badge').length === 15)
  command('next')
  for (let i = 0; i < 15; i++) {
    command('confirmTurn')
    command('next')
  }
  await obs.waitForFunction(() => document.querySelectorAll('.suspicion').length === 15)
  await obs.waitForTimeout(5100) // The command limiter permits 50 actions per 5 s.
  command('next') // start the first defence
  for (let i = 0; i < 15; i++) command('next')
  await obs.locator('.air-header strong').filter({ hasText: 'Час на рішення' }).waitFor()
  command('next')
  const list = obs.locator('.vote-sheet .ballot')
  await list.waitFor()
  assert.equal(await list.locator('.ballot-pair').count(), 15)
  assert.ok(await list.evaluate((el) => el.scrollHeight <= el.clientHeight + 1))
  await shot(obs, 'obs-15-results')
  command('theme', { value: 'lebiga' })
  command('winner', { value: 'Перемога міста' })
  await obs.locator('.victor').waitFor()
  await obs.waitForTimeout(900)
  assert.equal(await obs.locator('.victor .final-roster > div').count(), 15)
  assert.ok(await obs.locator('.victor').evaluate((e) => e.scrollHeight <= e.clientHeight + 1))
  await shot(obs, 'obs-winner')
  assert.equal(await obs.locator('.final-seat').count(), 0)
  command('discussion')
  await obs.locator('.victor').waitFor({ state: 'hidden' })
  await obs.locator('.final-seat').first().waitFor()
  assert.equal(await obs.locator('.final-status').count(), 15)
  assert.equal(await obs.locator('.final-seat .caption em[data-role]').count(), 15)
  assert.equal(await obs.locator('.final-seat .farewell').count(), 0)
  assert.equal(await obs.locator('.final-portrait .art').count(), 15)
  assert.ok(
    await obs.locator('.final-status').evaluateAll((items) =>
      items.every((e) => {
        const caption = e.parentElement
        return (
          e.getBoundingClientRect().bottom <=
          Math.min(
            caption.querySelector('b').getBoundingClientRect().top,
            caption.querySelector('em').getBoundingClientRect().top,
          ) +
            1
        )
      }),
    ),
  )
  await shot(obs, 'obs-15-final')
  command('mvp', { target: 3, value: 1 })
  for (const [i, guest] of table.entries())
    guest.emit('act', { type: 'mvp', value: 1, target: i === 2 ? 1 : 3 })
  await obs.locator('.mvp-result strong').filter({ hasText: '№3 · ' }).waitFor()
  await obs.locator('.mvp-result').waitFor({ state: 'hidden' })
  command('obsStats', { value: true })
  await obs.locator('.air-stats em').filter({ hasText: 'MVP' }).waitFor()
  for (const h of [1080, 1440, 2160]) {
    if (h !== 1080) command('obsHeight', { value: h })
    await obs.setViewportSize({ width: (16 * h) / 9, height: h })
    await obs.locator('[data-resolution="' + (16 * h) / 9 + 'x' + h + '"]').waitFor()
    await obs.waitForFunction(
      () =>
        Math.abs(document.querySelector('.air-stats').getBoundingClientRect().height - innerHeight) < 2,
    )
    const fits = await obs.locator('.air-stats li').evaluateAll(
      (items) =>
        items.length === 15 &&
        items.every((el) => {
          const r = el.getBoundingClientRect()
          return (
            r.top >= 0 &&
            r.left >= 0 &&
            r.bottom <= innerHeight &&
            r.right <= innerWidth &&
            el.scrollWidth <= el.clientWidth + 1 &&
            el.scrollHeight <= el.clientHeight + 1
          )
        }),
    )
    assert.ok(fits)
    if (h === 1080) await shot(obs, 'obs-15-stats')
  }
  console.log('Scene sizes, centered OBS grids, holiday themes, header heights and setup warnings OK')
  assert.deepEqual(errors, [])
} finally {
  for (const socket of sockets) socket.disconnect()
  await browser.close()
}
