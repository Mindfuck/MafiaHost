import { chromium } from '@playwright/test'
import assert from 'node:assert/strict'
import { writeFileSync } from 'node:fs'
const base = process.env.BASE_URL || 'http://127.0.0.1:3000'
const headers = { 'x-mafia': 'setup', 'content-type': 'application/json' }
const { settings } = await (await fetch(base + '/api/setup', { headers })).json()
const links = await (
  await fetch(base + '/api/create', { method: 'POST', headers, body: JSON.stringify(settings) })
).json()
assert.ok(links.id)
const b = await chromium.launch({
  executablePath: process.env.CHROME || undefined,
  args: [
    '--use-fake-device-for-media-stream',
    '--use-fake-ui-for-media-stream',
    '--disable-background-timer-throttling',
    '--disable-backgrounding-occluded-windows',
  ],
})
const errors = []
const shots = process.env.SHOTS
try {
  for (const mobile of [false, true]) {
    const p = await b.newPage({
      viewport: mobile ? { width: 390, height: 820 } : { width: 1380, height: 850 },
      hasTouch: mobile,
    })
    p.setDefaultTimeout(50000)
    p.on('pageerror', (e) => errors.push(e.message))
    let uploads = 0
    await p.route('**/api/report', (route) => {
      uploads++
      return route.abort()
    })
    await p.goto(mobile ? links.play : links.host)
    if (mobile) {
      await p.getByPlaceholder('Введіть ім’я').fill('ГістьПриватно')
      await p.getByText('Сісти за стіл').click()
    } else await p.getByRole('button', { name: 'Застосувати' }).click()
    await p.waitForFunction(() => document.querySelector('.tile video[data-local]')?.videoWidth > 0)
    await p.evaluate(() => {
      new MutationObserver((records) => {
        for (const rec of records)
          for (const el of rec.addedNodes)
            if (el instanceof HTMLElement && el.inert && el.matches('.table'))
              window.censored =
                !el.querySelector('video,.cover') && !el.innerText.includes('ГістьПриватно')
      }).observe(document.body, { childList: true })
    })
    const button = (name) => p.getByRole('button', { name, exact: true })
    await button('Повідомити про проблему').click()
    const screen = p.locator('.screen-preview img')
    await p
      .locator('.screen-preview img, .report-form [role=status]:has-text("недоступний")')
      .first()
      .waitFor()
    assert.equal(await screen.count(), 1)
    assert.equal(await p.evaluate(() => window.censored), true)
    const original = await screen.getAttribute('src')
    assert.ok(original.startsWith('data:image/jpeg;base64,'))
    if (shots) {
      writeFileSync(shots + '/screen-' + mobile + '.jpg', Buffer.from(original.split(',')[1], 'base64'))
      await p.screenshot({ path: shots + '/report-' + mobile + '.png' })
    }
    await p.getByLabel('Заголовок').fill('Тест анотацій')
    await button('Прикріпити').click()
    await button('Відкріпити').click()
    await button('Редагувати знімок столу').click()
    const canvas = p.locator('.canvas-frame canvas')
    await p.waitForFunction(() => document.querySelector('.canvas-frame canvas')?.width > 1)
    const draw = async () => {
      const r = await canvas.boundingBox()
      await p.mouse.move(r.x + 0.15 * r.width, r.y + 0.3 * r.height)
      await p.mouse.down()
      await p.mouse.move(r.x + 0.56 * r.width, r.y + 0.62 * r.height, { steps: 12 })
      await p.mouse.up()
    }
    await draw()
    const data = () => canvas.evaluate((el) => el.toDataURL('image/jpeg', 0.65))
    const pen = await data()
    await p.getByTitle('Скасувати зміну').click()
    assert.ok((await data()) !== pen)
    await p.getByTitle('Повернути зміну').click()
    assert.ok((await data()) === pen)
    await button('Текст').click()
    await p.getByPlaceholder('Введіть підпис').fill('Ось тут')
    const box = await canvas.boundingBox()
    if (mobile) await p.touchscreen.tap(box.x + 0.27 * box.width, box.y + 0.72 * box.height)
    else await p.mouse.click(box.x + 0.27 * box.width, box.y + 0.72 * box.height)
    await button('Додати').click()
    assert.ok((await data()) !== pen)
    if (shots) await p.screenshot({ path: shots + '/edit-' + mobile + '.png' })
    await button('Затулити').click()
    await draw()
    await button('Зберегти й прикріпити').click()
    await button('Відкріпити').waitFor()
    assert.equal(await p.getByLabel('Заголовок').inputValue(), 'Тест анотацій')
    assert.ok((await screen.getAttribute('src')) !== original)
    await p
      .getByLabel('Вибрати зображення')
      .setInputFiles({
        name: 'picture.jpg',
        mimeType: 'image/jpeg',
        buffer: Buffer.from(original.split(',')[1], 'base64'),
      })
    await button('Редагувати знімок 1').click()
    await p.waitForFunction(() => document.querySelector('.canvas-frame canvas')?.width > 1)
    await draw()
    await button('Зберегти зміни').click()
    await button('Прибрати знімок 1').click()
    await button('Закрити').click()
    assert.equal(uploads, 0)
    assert.deepEqual(errors, [])
    console.log(
      'Capture with redactions, attach, detach, ink, undo, text, mask and upload edits OK',
      mobile ? 'mobile' : 'desktop',
    )
    await p.close()
  }
} finally {
  await b.close()
}
