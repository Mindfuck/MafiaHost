import { chromium } from '@playwright/test'
import { io } from 'socket.io-client'
import assert from 'node:assert/strict'

const base = process.env.BASE_URL || 'http://127.0.0.1:3000'
const headers = { 'x-mafia': 'setup', 'content-type': 'application/json' }
const { settings } = await (await fetch(base + '/api/setup', { headers })).json()
const room = {
  ...settings,
  seats: 6,
  effects: true,
  peaceful: false,
  nightMode: 'AUTO',
  roles: { don: 1, mafia: 0, sheriff: 1, doctor: 0, escort: 0, maniac: 0 },
}
const links = await (
  await fetch(base + '/api/create', { headers, method: 'POST', body: JSON.stringify(room) })
).json()
const browser = await chromium.launch({
  executablePath: process.env.CHROME || undefined,
  args: [
    '--use-fake-device-for-media-stream',
    '--use-fake-ui-for-media-stream',
    '--autoplay-policy=no-user-gesture-required',
  ],
})
const errors = [],
  sockets = []
async function open(url, width, height) {
  const p = await browser.newPage({ viewport: { width, height }, hasTouch: width < 500 })
  p.on('pageerror', (e) => errors.push(e.message))
  p.setDefaultTimeout(45000)
  await p.addInitScript(() => {
    Object.defineProperty(navigator, 'wakeLock', {
      value: {
        async request(type) {
          window.locked = type
          return {
            async release() {
              window.locked = null
            },
          }
        },
      },
    })
  })
  await p.goto(url)
  return p
}
async function shot(p, name) {
  if (process.env.SHOTS) await p.screenshot({ path: process.env.SHOTS + '/' + name + '.png' })
}
try {
  const guest = await open(links.play, 390, 815)
  await guest.getByPlaceholder('Введіть ім’я').fill('Катя')
  await guest.getByText('Сісти за стіл').click()
  await guest.waitForFunction(() => window.locked === 'screen')
  for (const name of ['Остап', 'Софія', 'Назар']) {
    const bot = io(base, { transports: ['websocket'], forceNew: true })
    sockets.push(bot)
    assert.ok(
      (await bot.timeout(15000).emitWithAck('join', { user: 'play', id: links.id, token: '', name }))
        .ticket,
    )
  }
  const host = await open(links.host, 1440, 900)
  await host.getByRole('button', { name: 'Закрити', exact: true }).click()
  const tile = (n) => host.locator('[data-seat="' + n + '"]')
  await host.waitForFunction(() => document.querySelector('[data-seat="1"] video')?.videoWidth > 0)
  await tile(1).hover()
  assert.deepEqual(
    await tile(1).evaluate((el) => {
      const frame = getComputedStyle(el, '::after')
      return [frame.outlineWidth, frame.zIndex, frame.pointerEvents]
    }),
    ['2px', '5', 'none'],
  )
  await shot(host, 'lobby-slots')
  await tile(1).dragTo(tile(6))
  await tile(6).getByText('Катя').waitFor()
  await guest.locator('[data-seat="6"] .caption b').filter({ hasText: 'Катя' }).waitFor()
  await host.getByTitle('Прибрати місце №1').click()
  await tile(5).getByText('Катя').waitFor()
  await tile(5).dragTo(tile(1))
  await tile(1).getByText('Катя').waitFor()
  await host.getByText('Склад · 4/5').click()
  await host.getByText('Додати місце').click()
  await host.getByText('За столом 4 з 6').waitFor()
  await host.getByLabel('Лікар').selectOption('1')
  await host.getByText('Зберегти склад').click()
  await host.getByText('Склад · 4/6').click()
  assert.equal(await host.getByLabel('Лікар').inputValue(), '1')
  await host.getByLabel('Лікар').selectOption('0')
  await host.getByText('Зберегти склад').click()
  console.log('Wake lock, drag, vacant slots and lobby composition OK')
  await host.getByText('Роздати ролі по черзі').click()
  await host.getByLabel('Видати роль').selectOption('don')
  await host.waitForFunction(
    () => document.querySelector('select[aria-label="Кому роздати"]')?.value === '2',
  )
  await host.getByLabel('Видати роль').selectOption('sheriff')
  await host.getByText('Роздати решту · 2').click()
  await host.getByText(/Перша ніч/).click()
  await host.locator('.phase').getByText('Місто засинає').waitFor()
  assert.equal(await host.locator('.active-turn,.options').count(), 0)
  await host.getByText('Почати знайомство', { exact: true }).click()
  await host.getByText(/Далі → Знайомство з шерифом/).click()
  await host.getByText('Почати нічні ходи').click()
  await host.locator('[data-seat="1"].active-turn').waitFor()
  await host.waitForFunction(() => document.querySelector('[data-seat="1"] video')?.videoWidth > 0)
  assert.ok(await tile(1).evaluate((el) => getComputedStyle(el).cursor === 'pointer'))
  const coords = () =>
    host
      .locator('.stage .tile')
      .evaluateAll((tiles) =>
        tiles.map((t) => [t.offsetTop, t.offsetLeft, t.offsetWidth, t.offsetHeight]),
      )
  // The previous phase can still be on screen when the socket snapshot arrives.
  await host.locator('.announcement:not([data-settling])').waitFor()
  const before = await coords()
  await tile(1).click()
  await host.locator('[data-seat="1"].proposed').waitFor()
  await tile(3).click()
  await guest.locator('[data-seat="3"].proposed').waitFor()
  await guest.locator('[data-seat="3"] .visits [data-action="MAFIA"][data-state="proposal"]').waitFor()
  await host.locator('.night-trace span').filter({ hasText: '№1 → №3' }).waitFor()
  assert.equal(await host.locator('.night-trace span').count(), 1)
  assert.deepEqual(await coords(), before)
  assert.equal(
    await host.evaluate(() => document.getAnimations().some((a) => a.id === 'seat-shift')),
    false,
  )
  await host.evaluate(() => {
    window.effects = []
    new MutationObserver((records) =>
      records.forEach((r) =>
        r.addedNodes.forEach((el) => {
          if (el.nodeName === 'CANVAS' && el.dataset.effect)
            window.effects.push([el.dataset.effect, r.target.dataset.seat])
        }),
      ),
    ).observe(document.querySelector('.stage'), { subtree: true, childList: true })
  })
  const next = host.getByText(/Підтвердити вибір і завершити хід/)
  assert.ok(await next.isDisabled())
  await guest.locator('[data-seat="3"].proposed.can-pick').tap()
  await tile(3).locator('.turn-tag').filter({ hasText: 'Обрано' }).waitFor()
  await tile(2).click()
  const selected = host.locator('.options [aria-pressed=true]')
  await host.locator('.options .pending-choice').waitFor()
  assert.deepEqual(await selected.allTextContents(), ['2'])
  await guest.getByRole('button', { name: 'Скасувати', exact: true }).click()
  await host.locator('.options .chosen').waitFor()
  assert.deepEqual(await selected.allTextContents(), ['3'])
  await next.click()
  await host.getByText('Перейти до ходу дона').waitFor()
  assert.equal(await guest.locator('.can-pick').count(), 0)
  await host.waitForFunction(() => window.effects.some(([effect]) => effect === 'shot'))
  await host.getByText('Перейти до ходу дона').click()
  await guest.locator('.phase').getByText('Перевірка Дона').waitFor()
  await tile(3).locator('.visits [data-state="confirmed"]').waitFor()
  assert.equal(await tile(1).evaluate((el) => getComputedStyle(el).cursor), 'not-allowed')
  await tile(1).click()
  assert.equal(await host.locator('.modal').count(), 0)
  await guest.locator('[data-seat="2"].can-pick').tap()
  await host.locator('[data-seat="2"].targeted').waitFor()
  await next.click()
  await guest.locator('[data-seat="2"] canvas[data-effect=don]').waitFor()
  assert.equal(await guest.locator('.check-reveal').count(), 0)
  await guest.locator('.inspection strong').filter({ hasText: 'Шериф' }).waitFor()
  assert.equal(await guest.locator('.table-fx').count(), 0)
  assert.equal(await guest.locator('.check-reveal[data-role=sheriff] .art').count(), 1)
  assert.equal(await host.locator('.check-reveal').count(), 0)
  await host.locator('.inspection strong').filter({ hasText: 'Шериф' }).waitFor()
  await guest.locator('[data-seat="2"] .known-role .lucide-eye').waitFor()
  assert.equal(await guest.locator('[data-seat="2"] .my-mark').count(), 0)
  await guest.waitForTimeout(550)
  await shot(guest, 'inspection-phone')
  await shot(host, 'inspection')
  await host.getByText('Перейти до ходу шерифа').click()
  assert.deepEqual(await host.evaluate(() => window.effects), [
    ['shot', '3'],
    ['don', '2'],
  ])
  await host.getByTitle('Відкрити лог гри').click()
  await host.locator('.game-log').getByText('Перевірка №1 → №2 · Шериф', { exact: true }).waitFor()
  await shot(host, 'host-log')
  await host.getByRole('button', { name: 'Закрити', exact: true }).click()
  await guest.locator('.phase').getByText('Перевірка шерифа').waitFor()
  await guest.locator('[data-seat="2"] .visits [title*="Шериф"] .lucide-eye').waitFor()
  assert.equal(await guest.locator('.inspection').count(), 0)
  const roleColor = (role) =>
    host
      .locator('.tile[data-role=' + role + '] .caption em[data-role]')
      .evaluate((el) => getComputedStyle(el).color)
  const donColor = await roleColor('don')
  for (const p of [guest, host]) {
    const mark = p.locator('[data-seat="2"] .visits [data-action=DON]')
    assert.equal(await mark.evaluate((el) => getComputedStyle(el).color), donColor)
  }
  await tile(1).click()
  await tile(1).locator('.turn-tag[title="Пропозиція"]').waitFor()
  const sheriff = tile(1).locator('.visits [data-action=SHERIFF]')
  assert.equal(await sheriff.evaluate((el) => getComputedStyle(el).color), await roleColor('sheriff'))
  await host.locator('.confirm-pick').click()
  const primary = host.locator('.controls .primary:enabled')
  const colors = () =>
    primary.evaluate(async (button) => {
      await Promise.all(button.getAnimations().map((a) => a.finished))
      const { backgroundImage, backgroundColor, color } = getComputedStyle(button)
      return [backgroundImage, backgroundColor, color]
    })
  for (const theme of ['noir', 'club', 'lebiga', 'deco', 'midnight', 'newyear', 'halloween']) {
    await host.getByTitle('Налаштування').click()
    await host.getByLabel('Тема', { exact: true }).selectOption(theme)
    await host.locator('.table[data-theme="' + theme + '"]').waitFor()
    await host.getByRole('button', { name: 'Закрити', exact: true }).click()
    await host.mouse.move(0, 0)
    const rest = await colors()
    await primary.hover()
    assert.deepEqual(await colors(), rest, theme)
  }
  assert.deepEqual(errors, [])
  console.log(
    'Night proposal, touch selection, private check, result on card and host-controlled transition OK',
  )
} finally {
  for (const s of sockets) s.disconnect()
  await browser.close()
}
