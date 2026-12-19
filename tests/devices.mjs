import { chromium } from '@playwright/test'
import assert from 'node:assert/strict'
const base = process.env.BASE_URL || 'http://127.0.0.1:3000'
const headers = { 'x-mafia': 'setup', 'content-type': 'application/json' }
const { settings } = await (await fetch(base + '/api/setup', { headers })).json()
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
  await host.getByRole('button', { name: 'Закрити', exact: true }).click()
  const player = await page(links.play, 'audio')
  await player.getByText('Мікрофон · Немає дозволу').waitFor()
  await player.waitForFunction(() => document.querySelector('.mirror video')?.videoWidth > 0)
  await shot(player, 'denied')
  await player.getByText('Повторити запит').click()
  await player.getByText('Тест динаміків').click()
  await player.getByText('Чути звук').waitFor()
  await player.getByText('Записати 3 с').click()
  const clip = player.getByLabel('Прослухати запис')
  await clip.waitFor()
  await clip.evaluate((el) => el.play())
  await player.waitForFunction(() => document.querySelector('audio')?.currentTime > 0.2)
  assert.deepEqual(await counts(player), { audio: 2, video: 1 })
  await player.getByPlaceholder('Введіть ім’я').fill('Гравець')
  await shot(player, 'device-test')
  await player.getByText('Сісти за стіл').click()
  await playing(host)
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
  await player.evaluate(() => window.dispatchEvent(new Event('online')))
  await player.waitForFunction((old) => {
    const el = document.querySelector('[data-seat="1"] video')
    const id = el?.srcObject?.getVideoTracks()[0]?.id
    return id && id !== old && el.videoWidth > 0
  }, before)
  await playing(host)
  console.log('Android network recovery path restored the outbound feed')
  await host.locator('[data-seat="1"]').click()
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
      const tiles = [...document.querySelectorAll('.tile')]
      const rects = tiles.map((t) => t.getBoundingClientRect())
      return (
        rects.length === 4 &&
        new Set(rects.map((r) => Math.round(r.left))).size === 2 &&
        new Set(rects.map((r) => Math.round(r.top))).size === 2 &&
        Math.max(...rects.map((r) => r.width)) - Math.min(...rects.map((r) => r.width)) < 2 &&
        tiles.every((t) => getComputedStyle(t.querySelector('video')).objectFit === 'contain')
      )
    })
    await shot(player, 'grid-' + width)
  }
  console.log('Four equal tiles, uncropped video in landscape and portrait OK')
  const obs = await page(links.broadcast)
  await obs.locator('.tile').first().waitFor()
  assert.deepEqual(await counts(obs), { audio: 0, video: 0 })
  assert.equal(errors, 0)
  await playing(obs)
  await host.getByTitle('Вимкнути всі камери за столом').click()
  await host.getByTitle('Вимкнути всі мікрофони за столом').click()
  await player.getByText(/Блокування діє лише за столом/).waitFor()
  await host.waitForFunction(
    () =>
      !document.querySelector('[data-seat="1"] video') &&
      ![...document.querySelectorAll('.table > audio')].some((a) => a.srcObject?.active),
  )
  await playing(obs)
  await host.getByTitle('Дозволити всі камери за столом').click()
  await host.getByTitle('Дозволити всі мікрофони за столом').click()
  await playing(host)
  console.log('OBS does not request devices and retains permitted sources during table-wide controls')
} finally {
  await browser.close()
}
