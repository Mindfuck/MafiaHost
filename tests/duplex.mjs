// Exercise the actual packaged app and SFU. Synthetic input never opens the runner's devices.
import { chromium } from '@playwright/test'
import assert from 'node:assert/strict'
const base = process.env.BASE_URL || 'http://127.0.0.1:3000'
const headers = { 'x-mafia': 'setup', 'content-type': 'application/json' }
const setup = await (await fetch(base + '/api/setup', { headers })).json()
const links = process.env.DUPLEX_RECENT
  ? setup.recent
  : await (
      await fetch(base + '/api/create', {
        headers,
        method: 'POST',
        body: JSON.stringify(setup.settings),
      })
    ).json()
assert.ok(links?.id)
const browser = await chromium.launch({
  executablePath: process.env.CHROME || undefined,
  args: [
    '--use-fake-device-for-media-stream',
    '--use-fake-ui-for-media-stream',
    '--autoplay-policy=no-user-gesture-required',
    '--disable-background-timer-throttling',
  ],
})
async function open(url) {
  const p = await browser.newPage()
  p.setDefaultTimeout(60000)
  await p.addInitScript(() => {
    const connections = new Set()
    const Native = window.RTCPeerConnection
    window.RTCPeerConnection = class extends Native {
      constructor(...args) {
        super(...args)
        connections.add(this)
      }
    }
    window.received = async () => {
      let audio = 0,
        video = 0
      for (const pc of connections) {
        if (pc.connectionState !== 'connected') continue
        const stats = await pc.getStats()
        stats.forEach((s) => {
          if (s.type !== 'inbound-rtp') return
          if (s.kind === 'audio') audio += s.totalSamplesReceived || 0
          if (s.kind === 'video') video += s.framesDecoded || 0
        })
      }
      return { audio, video }
    }
  })
  await p.goto(url)
  return p
}
async function streams(page, remote) {
  await page.waitForFunction(async (seat) => {
    const video = document.querySelector('[data-seat="' + seat + '"] video')
    const sound = document.querySelector('.table > audio')
    const { audio, video: frames } = await window.received()
    return (
      audio > 0 &&
      frames > 0 &&
      video?.videoWidth > 0 &&
      !video.hidden &&
      sound?.srcObject?.active &&
      !sound.paused
    )
  }, remote)
  const snapshot = await page.evaluate(() => window.received())
  await page.waitForFunction(async (before) => {
    const current = await window.received()
    return current.audio > before.audio && current.video > before.video
  }, snapshot)
}
try {
  const panel = await open(links.host)
  await panel.getByText('Застосувати', { exact: true }).click()
  const guest = await open(links.play)
  await guest.getByPlaceholder('Введіть ім’я').fill('Гість')
  await guest.getByText('Сісти за стіл', { exact: true }).click()
  await Promise.all([streams(panel, 1), streams(guest, 0)])
  console.log('Both peers decoded moving remote audio and video through LiveKit')
  await panel.locator('.bar').getByTitle('Перевірити з’єднання').click()
  await panel.getByText(/Кімната й LiveKit доступні/).waitFor()
  await guest.getByText('Пульт отримує відео').waitFor()
  await Promise.all([streams(panel, 1), streams(guest, 0)])
  guest.once('dialog', (d) => d.accept())
  await guest.getByTitle('Вийти з кімнати').click()
  await guest.getByText('Ви вийшли з кімнати').waitFor()
  await panel.locator('[data-seat="1"].vacant').waitFor()
  assert.equal(
    await guest.evaluate(() => Object.keys(localStorage).some((k) => k.startsWith('seat-'))),
    false,
  )
  console.log('Panel reconnected in both directions, guest left and released the lobby seat')
} finally {
  await browser.close()
}
