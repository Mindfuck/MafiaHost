import { chromium } from '@playwright/test'
import assert from 'node:assert/strict'
const base = process.env.BASE_URL || 'http://127.0.0.1:3000'
const browser = await chromium.launch({
  executablePath: process.env.CHROME || undefined,
  args: [
    '--use-fake-device-for-media-stream',
    '--use-fake-ui-for-media-stream',
    '--autoplay-policy=no-user-gesture-required',
    '--disable-background-timer-throttling',
    '--disable-backgrounding-occluded-windows',
  ],
})
let errors = 0
async function page(url, n) {
  const p = await browser.newPage({ viewport: { width: 1366, height: 860 } })
  p.on('pageerror', (e) => {
    errors++
    console.error(n, e.message)
  })
  p.on('console', (m) => {
    if (['warning', 'error'].includes(m.type()))
      console.log(
        n,
        m
          .text()
          .slice(0, 140)
          .replace(/access_token=\S+/g, '…'),
      )
  })
  p.setDefaultTimeout(35000)
  await p.goto(url)
  return p
}
const dump = async (p, name) => {
  if (process.env.SHOTS)
    await p.screenshot({ path: process.env.SHOTS + '/' + name + '.png', fullPage: true })
}
const count = (p) =>
  p.evaluate(
    () =>
      Array.from(document.querySelectorAll('[data-seat] video')).filter(
        (x) => x.videoWidth > 0 && !x.hidden,
      ).length,
  )
try {
  const setup = await page(base + '/setup', 'setup')
  await setup.getByText('Підключено', { exact: true }).waitFor()
  await dump(setup, 'setup')
  await setup.getByText('Далі').click()
  await setup.getByText('Шоу-гра').click()
  await setup.getByLabel('Кількість місць').fill('4')
  await setup.getByLabel('Мафія', { exact: true }).fill('0')
  await dump(setup, 'config')
  await setup.getByText('Створити кімнату').click()
  await setup.getByText('Для гостей').waitFor()
  const [play, host, obs] = await setup.locator('.service a').evaluateAll((el) => el.map((a) => a.href))
  const panel = await page(host, 'host')
  await panel.getByTitle('Камера').click()
  await panel.getByTitle('Мікрофон').click()
  const clients = []
  for (const name of ['Аліса', 'Олег', 'Марта', 'Василь']) {
    const guest = await page(play, name)
    await guest.getByPlaceholder('Введіть ім’я').fill(name)
    if (!clients.length) await dump(guest, 'guest')
    if (clients.length) {
      await guest.getByRole('button', { name: 'Камера' }).click()
      await guest.getByRole('button', { name: 'Мікрофон' }).click()
    }
    await guest.getByText('Сісти за стіл').click()
    await guest.locator('.tile').first().waitFor()
    clients.push(guest)
  }
  const broadcast = await page(obs, 'obs')
  await broadcast.locator('.tile').first().waitFor()
  await panel.waitForTimeout(4000)
  console.log('Cameras in lobby', await Promise.all([panel, ...clients, broadcast].map(count)))
  await dump(panel, 'host')
  await dump(clients[0], 'play')
  await panel.getByText('Роздати ролі').click()
  await panel.getByText('Перша ніч').click()
  await panel.waitForTimeout(2200)
  await dump(clients[0], 'night')
  console.log('Night', await Promise.all([panel, ...clients, broadcast].map(count)))
  assert.equal(await broadcast.locator('.caption em').count(), 0)
  for (const [i, c] of clients.entries()) {
    assert.equal(await c.locator('.tile').count(), 5)
    // One Don and no other mafia. The only other feed should be the host.
    assert.equal(await count(c), i === 0 ? 2 : 1)
  }
  await panel.getByText('Наступна фаза').click()
  await panel.getByText('Почати промови').click()
  await panel.waitForTimeout(2800)
  await dump(panel, 'speech')
  console.log('Day', await Promise.all([panel, ...clients, broadcast].map(count)))
  assert.equal(await count(panel), 2)
  assert.equal(await count(clients[0]), 2)
  assert.equal(await count(broadcast), 2)
  assert.equal(await clients[0].getByTitle('Мікрофон').isEnabled(), true)
  assert.equal(await clients[1].getByTitle('Мікрофон').isEnabled(), false)
  await panel.getByTitle('Скасувати', { exact: true }).click()
  await panel.getByText('Почати промови').waitFor()
  await panel.getByTitle('Повторити крок').click()
  await panel.getByText('Наступний', { exact: true }).waitFor()
  await clients[0].reload()
  await clients[0].getByText('№1 · Аліса').waitFor()
  assert.equal(errors, 0)
  console.log('Browser smoke OK')
} finally {
  await browser.close()
}
