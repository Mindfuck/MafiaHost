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
    // An audio element with a live stream must contain only peer receiver tracks.
    window.outputPeers = () => {
      const remote = new Set([...connections].flatMap((pc) => pc.getReceivers().map((r) => r.track)))
      const outputs = [...document.querySelectorAll('audio')].filter(
        (el) => el.srcObject?.active && !el.paused && !el.muted,
      )
      if (outputs.some((el) => el.srcObject.getAudioTracks().some((t) => !remote.has(t))))
        return ['loopback']
      return outputs.map((el) => el.dataset.peer).sort()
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
  await page.waitForFunction((seat) => {
    const video = document.querySelector('[data-seat="' + seat + '"] video')
    return video?.videoWidth > 0 && !video.hidden && window.outputPeers().includes(String(seat))
  }, remote)
  const start = await page.evaluate(() => window.received())
  const end = Date.now() + 45000
  do {
    await page.waitForTimeout(250)
    const current = await page.evaluate(() => window.received())
    if (current.audio > start.audio && current.video > start.video) return
  } while (Date.now() < end)
  assert.fail('Audio samples and decoded frames did not advance for seat ' + remote)
}
try {
  const panel = await open(links.host)
  await panel.getByText('Застосувати', { exact: true }).click()
  const guest = await open(links.play)
  await guest.getByPlaceholder('Введіть ім’я').fill('Гість')
  await guest.getByText('Сісти за стіл', { exact: true }).click()
  await Promise.all([streams(panel, 1), streams(guest, 0)])
  assert.deepEqual(await guest.evaluate(() => window.outputPeers()), ['0'])
  assert.deepEqual(await panel.evaluate(() => window.outputPeers()), ['1'])
  const obs = await open(links.broadcast)
  await obs.waitForFunction(() => window.outputPeers().length === 2)
  assert.deepEqual(await obs.evaluate(() => window.outputPeers()), ['0', '1'])
  await guest.getByTitle('Налаштування', { exact: true }).click()
  const mic = guest.getByRole('slider', { name: 'Мій мікрофон' })
  await mic.fill('145')
  await guest.getByText('145%', { exact: true }).waitFor()
  await guest.getByRole('button', { name: 'Закрити', exact: true }).click()
  await streams(panel, 1)
  assert.deepEqual(await guest.evaluate(() => window.outputPeers()), ['0'])
  const tile = panel.locator('[data-seat="1"]')
  await tile.getByTitle('Вимкнути мікрофон за столом · №1').click()
  await guest.locator('#mic-restriction').filter({ hasText: 'Ведучий вимкнув мікрофон.' }).waitFor()
  const micButton = guest.getByTitle('Мікрофон', { exact: true })
  assert.ok(await micButton.isDisabled())
  const silent = (p) => p.waitForFunction(() => !window.outputPeers().includes('1'))
  await Promise.all([silent(panel), silent(obs)])
  await tile.click({ button: 'right' })
  await panel.getByLabel(/Стрімер · залишити в OBS/).click()
  await panel.getByRole('button', { name: 'Закрити', exact: true }).click()
  await guest.locator('#mic-restriction').filter({ hasText: 'лише звуком в OBS' }).waitFor()
  await obs.waitForFunction(() => window.outputPeers().includes('1'))
  await silent(panel)
  await micButton.click()
  await silent(obs)
  await micButton.click()
  await obs.waitForFunction(() => window.outputPeers().includes('1'))
  await silent(panel)
  await tile.getByTitle('Дозволити мікрофон за столом · №1').click()
  await streams(panel, 1)
  await obs.close()
  console.log(
    'Both peers decoded moving remote audio and video through LiveKit. OBS receives both, no local monitor with mic boost.',
  )
  await panel.locator('.bar').getByTitle('Перевірити з’єднання').click()
  await panel.getByText(/Кімната й LiveKit доступні/).waitFor()
  await guest.getByText('Пульт отримує відео').waitFor()
  await Promise.all([streams(panel, 1), streams(guest, 0)])
  assert.deepEqual(await guest.evaluate(() => window.outputPeers()), ['0'])
  assert.deepEqual(await panel.evaluate(() => window.outputPeers()), ['1'])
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
