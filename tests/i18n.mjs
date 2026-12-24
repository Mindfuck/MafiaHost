import assert from 'node:assert/strict'
import { chromium } from '@playwright/test'
const base = process.env.BASE_URL || 'http://127.0.0.1:3000'
const headers = { 'x-mafia': 'setup', 'content-type': 'application/json' }
const { settings } = await (await fetch(base + '/api/setup', { headers })).json()
const links = await (
  await fetch(base + '/api/create', {
    method: 'POST',
    headers,
    body: JSON.stringify({ ...settings, theme: 'noir', cardLayout: 'wide', effects: false }),
  })
).json()
const browser = await chromium.launch({
  executablePath: process.env.CHROME || undefined,
  args: ['--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream'],
})
const errors = []
async function page(url, width = 1280, height = 800) {
  const p = await browser.newPage({ viewport: { width, height } })
  p.setDefaultTimeout(60000)
  p.on('pageerror', (e) => errors.push(e.message))
  await p.goto(url)
  return p
}
async function check(p, selector = 'body') {
  const leftover = await p.locator(selector).evaluate((root) => {
    const values = []
    const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT)
    while (walker.nextNode()) {
      const el = walker.currentNode.parentElement
      if (!el.closest('.language,script,style,.updates details,[data-private] b'))
        values.push(walker.currentNode.textContent)
    }
    for (const el of root.querySelectorAll('[title],[placeholder],[aria-label]')) {
      if (el.closest('.language')) continue
      for (const attr of ['title', 'placeholder', 'aria-label']) values.push(el.getAttribute(attr) || '')
    }
    return values.filter((x) => /[а-яіїєґ]/i.test(x)).map((x) => x.trim().slice(0, 60))
  })
  assert.deepEqual(leftover, [])
}
async function shot(p, name) {
  if (process.env.SHOTS) await p.screenshot({ path: process.env.SHOTS + '/' + name + '.png' })
}
try {
  const setup = await page(base + '/setup')
  await setup.getByText('Майстер запуску', { exact: true }).waitFor()
  await setup.getByText('English', { exact: true }).click()
  await setup.getByRole('heading', { name: 'Setup wizard' }).waitFor()
  await setup.getByRole('button', { name: 'Next', exact: true }).click()
  await setup.getByText('Game format', { exact: true }).first().waitFor()
  await check(setup)
  const layout = setup.getByLabel('Table cards')
  await layout.evaluate((el) => {
    for (let d = el.closest('details'); d; d = d.parentElement.closest('details')) d.open = true
  })
  await layout.selectOption('standard')
  await setup.getByText('Українська', { exact: true }).click()
  assert.equal(await setup.getByLabel('Картки за загальним столом').inputValue(), 'standard')
  await setup.close()
  const guest = await page(links.play, 390, 844)
  await guest.getByText('English', { exact: true }).click()
  const input = guest.getByPlaceholder('Enter a name')
  await input.fill('Mira')
  await guest.waitForFunction(() => document.querySelector('.mirror video')?.videoWidth > 0)
  await guest.locator('.frame-settings summary').click()
  await guest.getByLabel('Mirror video').check()
  const sliders = guest.locator('.frame-settings input[type=range]')
  await sliders.first().press('End')
  await guest.locator('.mirror[data-pan]').scrollIntoViewIfNeeded()
  const frame = await guest.locator('.mirror').boundingBox()
  const x = frame.x + frame.width / 2, y = frame.y + frame.height / 2
  await guest.mouse.move(x, y)
  await guest.mouse.down()
  await guest.mouse.move(x, y - 24)
  await guest.mouse.up()
  assert.ok(Number(await sliders.nth(2).inputValue()) > 50)
  assert.ok(Math.abs(frame.width / frame.height - 16 / 9) < 0.002)
  await check(guest)
  await shot(guest, 'en-camera')
  await guest.getByText('Take a seat', { exact: true }).click()
  await guest.locator('.phase').getByText('Lobby').waitFor()
  const tile = guest.locator('.tile[data-seat="1"]')
  await tile.getByText('Mira').waitFor()
  await guest.waitForFunction(() =>
    document.querySelector('.tile[data-seat="1"] video')?.style.transform.includes('scaleX(-1)'),
  )
  const box = await tile.boundingBox()
  assert.ok(Math.abs(box.width / box.height - 16 / 9) < 0.002)
  await check(guest)
  await shot(guest, 'en-mobile')
  await guest.getByTitle('Settings', { exact: true }).click()
  await guest.getByText('Enhanced animations').waitFor()
  await check(guest, '.modal')
  const session = await guest.evaluate(() => performance.timeOrigin)
  await guest.getByText('Українська', { exact: true }).click()
  await guest.getByText('Покращені анімації').waitFor()
  assert.equal(await guest.evaluate(() => performance.timeOrigin), session)
  await guest.getByRole('button', { name: 'Закрити', exact: true }).click()
  await tile.getByText('Mira').waitFor()
  await guest.close()
  for (const [kind, title] of [
    ['host', 'Host'],
    ['broadcast', 'OBS stream'],
  ]) {
    const url = new URL(links[kind])
    url.searchParams.set('lang', 'en')
    const p = await page(url.href)
    if (kind === 'host') await p.getByRole('button', { name: 'Close', exact: true }).click()
    await p.locator('.presenter .seat-name').filter({ hasText: 'Host' }).waitFor()
    assert.equal(await p.title(), title + ' · Mafia')
    await check(p)
    if (kind === 'host') {
      await p.getByTitle('Settings', { exact: true }).click()
      await p.getByText('Enhanced animations').waitFor()
      await check(p, '.modal')
      await p.getByRole('button', { name: 'Close', exact: true }).click()
    }
    await shot(p, 'en-' + kind)
    await p.close()
  }
  assert.deepEqual(errors, [])
  console.log(
    'English wizard, camera framing, guest, host, OBS and language changes without reloading OK',
  )
} finally {
  await browser.close()
}
