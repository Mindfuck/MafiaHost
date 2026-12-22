import { chromium } from '@playwright/test'
import assert from 'node:assert/strict'
const base = process.env.BASE_URL || 'http://127.0.0.1:3000'
const headers = { 'x-mafia': 'setup', 'content-type': 'application/json' }
const { settings } = await (await fetch(base + '/api/setup', { headers })).json()
settings.seats = 4
settings.roles = { don: 1, mafia: 0, sheriff: 1, doctor: 0, maniac: 0, escort: 0 }
const links = await (
  await fetch(base + '/api/create', { headers, method: 'POST', body: JSON.stringify(settings) })
).json()
const browser = await chromium.launch({
  executablePath: process.env.CHROME || undefined,
  args: [
    '--use-fake-device-for-media-stream',
    '--use-fake-ui-for-media-stream',
    '--disable-background-timer-throttling',
    '--disable-backgrounding-occluded-windows',
  ],
})
let errors = 0
async function page(url, denied) {
  const p = await browser.newPage({ viewport: { width: 1366, height: 900 } })
  p.setDefaultTimeout(60000)
  p.on('pageerror', (e) => {
    errors++
    console.error(e.message)
  })
  await p.addInitScript((deny) => {
    if (deny === 'audio')
      Object.defineProperty(navigator, 'userAgent', { value: navigator.userAgent + ' Android' })
    if (deny === 'audio') {
      const connection = new EventTarget()
      Object.defineProperty(navigator, 'connection', { value: connection })
    }
    // Expose a second speaker in headless Chromium. Capture remains native.
    const list = navigator.mediaDevices.enumerateDevices.bind(navigator.mediaDevices)
    navigator.mediaDevices.enumerateDevices = async () => [
      ...(await list()),
      { kind: 'audiooutput', label: 'Навушники', deviceId: 'headphones' },
    ]
    HTMLMediaElement.prototype.setSinkId = async function (id) {
      this.dataset.sink = id
    }
    AudioContext.prototype.setSinkId = async (id) => {
      window.sink = id
    }
    const capture = navigator.mediaDevices.getUserMedia.bind(navigator.mediaDevices)
    window.inputs = { audio: 0, video: 0 }
    navigator.mediaDevices.getUserMedia = async (options) => {
      for (const kind of ['audio', 'video']) {
        if (options[kind] && ++window.inputs[kind] === 1 && kind === deny)
          throw new DOMException('Dismissed', 'NotAllowedError')
      }
      return capture(options)
    }
  }, denied)
  await p.goto(url)
  return p
}
const counts = (p) => p.evaluate(() => window.inputs)
const playing = (p) =>
  p.waitForFunction(() => {
    const video = document.querySelector('[data-seat="1"] video')
    const audio = document.querySelector('.table > audio')
    return video?.videoWidth > 0 && !video.hidden && audio?.srcObject?.active && !audio.paused
  })
const shot = (p, name) =>
  process.env.SHOTS && p.screenshot({ path: process.env.SHOTS + '/' + name + '.png', fullPage: true })
try {
  const host = await page(links.host.replace('127.0.0.1', 'localhost'), 'video')
  await host.getByText('Камера · Немає дозволу', { exact: true }).waitFor()
  await host.getByText('Записати 3 с').waitFor()
  assert.deepEqual(await counts(host), { audio: 1, video: 1 })
  await host.getByLabel('Динаміки').selectOption('headphones')
  await host.getByText('Застосувати').click()
  const player = await page(links.play, 'audio')
  await player.getByText('Мікрофон · Немає дозволу').waitFor()
  await player.waitForFunction(() => document.querySelector('.mirror video')?.videoWidth > 0)
  await shot(player, 'denied')
  await player.locator('.frame-settings summary').click()
  const adapt = player.getByLabel('Адаптувати зображення під розмір картки')
  assert.ok(await adapt.isChecked())
  await adapt.uncheck()
  assert.equal(
    await player.locator('.mirror video').evaluate((el) => getComputedStyle(el).objectFit),
    'cover',
  )
  await adapt.check()
  assert.equal(
    await player.locator('.mirror video').evaluate((el) => getComputedStyle(el).objectFit),
    'contain',
  )
  await player.locator('.frame-settings summary').click()
  await player.getByText('Повторити запит').click()
  await player.getByLabel('Динаміки').selectOption('headphones')
  await player.getByText('Тест динаміків').click()
  await player.waitForFunction(() => window.sink === 'headphones')
  await player.getByText('Чути звук').waitFor()
  await player.getByText('Записати 3 с').click()
  const clip = player.getByLabel('Прослухати запис')
  await clip.waitFor()
  assert.equal(await clip.getAttribute('data-sink'), 'headphones')
  await clip.evaluate((el) => el.play())
  await player.waitForFunction(() => document.querySelector('audio')?.currentTime > 0.2)
  assert.deepEqual(await counts(player), { audio: 2, video: 1 })
  await player.getByPlaceholder('Введіть ім’я').fill('Гравець')
  await shot(player, 'device-test')
  await player.getByText('Сісти за стіл').click()
  await playing(host)
  await host.locator('.table > audio[data-sink="headphones"]').first().waitFor({ state: 'attached' })
  await player.getByText('Пульт отримує відео').waitFor()
  assert.deepEqual(await counts(player), { audio: 2, video: 1 })
  assert.equal(await host.locator('[data-seat="0"] video').isHidden(), true)
  console.log(
    'Startup, permission retry, mic, local recording, video and audio on a receive-only panel OK',
  )
  await player.getByTitle('Перевірка пристроїв').click()
  await host.waitForFunction(
    () =>
      document.querySelector('[data-seat="1"] video')?.hidden &&
      !document.querySelector('.table > audio')?.srcObject?.active,
  )
  await player.getByText('Застосувати').click()
  await playing(host)
  await player.getByText('Пульт отримує відео').waitFor()
  await player.getByTitle('Налаштування').click()
  await player.getByText('Перепідключити медіа').click()
  await playing(host)
  await player.getByText('Пульт отримує відео').waitFor()
  assert.deepEqual(await counts(player), { audio: 2, video: 1 })
  console.log(
    'In-room check silences outgoing tracks, resumes, reconnects without a new permission request',
  )
  const before = await player
    .locator('[data-seat="1"] video')
    .evaluate((el) => el.srcObject.getVideoTracks()[0].id)
  await player.evaluate(() => {
    navigator.connection.saveData = true
    navigator.connection.dispatchEvent(new Event('change'))
  })
  await player.getByText(/якість відео тимчасово знижено/).waitFor()
  await player.waitForFunction(
    () =>
      document.querySelector('[data-seat="1"] video')?.srcObject?.getVideoTracks()[0]?.getSettings()
        .frameRate === 15,
  )
  await player.evaluate(() => {
    navigator.connection.saveData = false
    window.dispatchEvent(new Event('online'))
  })
  await player.waitForTimeout(2000)
  assert.equal(
    await player.locator('[data-seat="1"] video').evaluate((el) => el.srcObject.getVideoTracks()[0].id),
    before,
  )
  await playing(host)
  console.log('Android lowered camera frame rate in place, online event preserved the healthy feed')
  await host.locator('[data-seat="1"]').click()
  assert.equal(await host.locator('.modal').count(), 0)
  await host.locator('[data-seat="1"]').click({ button: 'right' })
  await host.getByRole('button', { name: 'Вимкнути мікрофон', exact: true }).click()
  await host.getByRole('button', { name: 'Вимкнути камеру', exact: true }).click()
  await player.getByText('Ведучий вимкнув мікрофон і камеру.').waitFor()
  await host.waitForFunction(
    () =>
      !document.querySelector('[data-seat="1"] video') &&
      !document.querySelector('.table > audio')?.srcObject?.active,
  )
  await host.getByRole('button', { name: 'Дозволити мікрофон', exact: true }).click()
  await host.getByRole('button', { name: 'Дозволити камеру', exact: true }).click()
  await host.getByRole('button', { name: 'Закрити', exact: true }).click()
  await playing(host)
  const tile = host.locator('[data-seat="1"]')
  await player.getByTitle('Камера', { exact: true }).click()
  await player.getByTitle('Мікрофон', { exact: true }).click()
  await tile.getByTitle('Вимкнути камеру за столом · №1').click()
  await tile.getByTitle('Вимкнути мікрофон за столом · №1').click()
  await player.getByText('Ведучий вимкнув мікрофон і камеру.').waitFor()
  await tile.getByTitle('Дозволити мікрофон за столом · №1').click()
  await tile.getByTitle('Дозволити камеру за столом · №1').click()
  await player.getByText('Ведучий вимкнув мікрофон і камеру.').waitFor({ state: 'hidden' })
  for (const label of ['Камера', 'Мікрофон']) {
    const control = player.getByTitle(label, { exact: true })
    assert.equal(await control.getAttribute('aria-pressed'), 'false')
    await control.click()
  }
  await playing(host)
  console.log('Panel restores both permissions and respects a personal mute')
  await player.reload()
  await player.getByRole('dialog', { name: 'Перевірка пристроїв' }).waitFor()
  // The simulated permission dismissal runs again in the new document.
  await player.getByText('Повторити запит').click()
  await player.getByRole('button', { name: 'Застосувати' }).click()
  await playing(host)
  await player.getByText('Пульт отримує відео').waitFor()
  console.log('Rejoin and retry OK')
  for (const name of ['Другий', 'Третій']) {
    const guest = await page(links.play)
    await guest.getByPlaceholder('Введіть ім’я').fill(name)
    for (const label of ['Мікрофон', 'Камера'])
      await guest.getByRole('button', { name: label, exact: true }).click()
    await guest.getByText('Сісти за стіл').click()
    await guest.locator('.tile').first().waitFor()
  }
  for (const [width, height] of [
    [1707, 860],
    [882, 1120],
  ]) {
    await player.setViewportSize({ width, height })
    await player.waitForFunction(() => {
      const tiles = [...document.querySelectorAll('.tile:not(.vacant)')]
      const rects = [...document.querySelectorAll('.tile')].map((t) => t.getBoundingClientRect())
      const rowSizes = Array.from(
        new Set(rects.map((r) => Math.round(r.top))),
        (y) => rects.filter((r) => Math.round(r.top) === y).length,
      )
      return (
        rects.length === 5 &&
        tiles.length === 4 &&
        Math.min(...rowSizes) >= 1 &&
        Math.max(...rowSizes) - Math.min(...rowSizes) <= 1 &&
        rects.every(
          (r) => r.width > 0 && r.height > 0 && r.right <= innerWidth && r.bottom <= innerHeight,
        ) &&
        tiles.every((t) => getComputedStyle(t.querySelector('video')).objectFit === 'contain')
      )
    })
    await shot(player, 'grid-' + width)
  }
  console.log('Balanced lobby including a vacant seat, uncropped video in landscape and portrait OK')
  const obs = await page(links.broadcast)
  await obs.locator('.tile').first().waitFor()
  assert.deepEqual(await counts(obs), { audio: 0, video: 0 })
  assert.equal(errors, 0)
  await playing(obs)
  await host.getByTitle('Вимкнути всі камери за столом').click()
  await host.getByTitle('Вимкнути всі мікрофони за столом').click()
  await player
    .locator('#mic-restriction')
    .filter({ hasText: /Ведучий вимкнув мікрофон і камеру/ })
    .waitFor()
  assert.ok(await player.getByTitle('Мікрофон', { exact: true }).isDisabled())
  await host.waitForFunction(
    () =>
      !document.querySelector('[data-seat="1"] video') &&
      ![...document.querySelectorAll('.table > audio')].some((a) => a.srcObject?.active),
  )
  await obs.waitForFunction(
    () =>
      document.querySelector('[data-seat="1"] video')?.videoWidth > 0 &&
      !document.querySelector('.table > audio[data-peer="1"]'),
  )
  await host.getByTitle('Дозволити всі камери за столом').click()
  await host.getByTitle('Дозволити всі мікрофони за столом').click()
  await playing(host)
  console.log('OBS does not request devices and retains permitted sources during table-wide controls')
} finally {
  await browser.close()
}
