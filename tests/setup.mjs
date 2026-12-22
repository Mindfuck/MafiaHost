import { chromium } from '@playwright/test'
import assert from 'node:assert/strict'
const base = process.env.BASE_URL || 'http://127.0.0.1:3000'
const headers = { 'x-mafia': 'setup', 'content-type': 'application/json' }
const original = await (await fetch(base + '/api/setup', { headers })).json()
assert.equal('reports' in original, false)
for (const route of ['report', 'reports/config']) {
  const response = await fetch(base + '/api/' + route, { method: 'POST', headers, body: '{}' })
  assert.equal(response.status, 404)
}
const browser = await chromium.launch({ executablePath: process.env.CHROME || undefined })
try {
  const page = await browser.newPage({ viewport: { width: 375, height: 810 } })
  page.setDefaultTimeout(45000)
  const errors = []
  page.on('pageerror', (e) => errors.push(e.message))
  let ready = false
  await page.route('**/api/setup', (route) =>
    route.fulfill({
      json: {
        ...original,
        port: 3077,
        live: true,
        tunnel: true,
        localOnly: false,
        local: false,
        url: 'https://example-test.trycloudflare.com',
        public: ready,
        tunnelState: ready ? 'ready' : 'late',
      },
    }),
  )
  await page.goto(base + '/setup')
  await page.getByText(/Тимчасову адресу вже отримано/).waitFor()
  assert.equal(await page.getByRole('button', { name: 'Далі', exact: true }).isDisabled(), true)
  assert.equal(await page.getByText('Тимчасовий тунель', { exact: true }).count(), 0)
  const issues = page.getByRole('link', { name: /GitHub Issues/ })
  assert.equal(await issues.getAttribute('href'), 'https://github.com/Mindfuck/MafiaHost/issues')
  assert.match(await issues.getAttribute('rel'), /noreferrer/)
  await page.locator('summary').filter({ hasText: 'Власний домен і TURN' }).click()
  await page.locator('summary').filter({ hasText: 'Як створити постійний' }).click()
  const guide = page.locator('.net .tunnel-guide')
  await guide.getByText('http://127.0.0.1:3077', { exact: true }).waitFor()
  const copy = await guide.innerText()
  for (const keyword of [
    'Nameservers',
    'DNSSEC',
    'Tunnel token',
    'Published application',
    'HTTP',
    '502',
    '1033',
  ])
    assert.ok(copy.includes(keyword), keyword)
  assert.ok(await guide.evaluate((g) => g.scrollWidth <= g.clientWidth + 1))
  if (process.env.SHOTS)
    await page.screenshot({ path: process.env.SHOTS + '/guide.png', fullPage: true })
  ready = true
  await page.getByRole('button', { name: 'Перевірити ще раз', exact: true }).click()
  await page.getByRole('button', { name: 'Далі', exact: true }).click()
  const chosen = page.locator('.choices .chosen')
  await page.getByText('Класична', { exact: true }).click()
  await page.getByLabel('Якість відео').selectOption('high')
  assert.match(await chosen.innerText(), /Класична/)
  await page.getByLabel('Промова, секунд').fill('40')
  assert.match(await chosen.innerText(), /Кастомний/)
  await page.getByText('Шоу-гра', { exact: true }).click()
  assert.equal(await page.getByLabel('Промова, секунд').inputValue(), '45')
  assert.equal(await page.getByLabel('Якість відео').inputValue(), 'high')
  await page.locator('summary').filter({ hasText: 'Правила, звук та оформлення' }).click()
  await page.getByLabel('Мафія може не стріляти').uncheck()
  assert.match(await chosen.innerText(), /Кастомний/)
  await page.getByText('Міська', { exact: true }).click()
  assert.ok(await page.getByLabel('Мафія може не стріляти').isChecked())
  await page.locator('summary').filter({ hasText: 'Склад ролей' }).click()
  await page.getByLabel('Мафія', { exact: true }).fill('1')
  assert.match(await chosen.innerText(), /Кастомний/)
  const custom = page.getByText('Кастомний', { exact: true })
  const mafia = page.getByLabel('Мафія', { exact: true })
  const doctor = page.getByLabel('Лікар', { exact: true })
  await page.getByLabel('Кількість місць').fill('11')
  await page.getByLabel('Промова, секунд').fill('50')
  await page.getByText('Шоу-гра', { exact: true }).click()
  assert.equal(await doctor.inputValue(), '0')
  await page.getByText('Класична', { exact: true }).click()
  assert.equal(await mafia.inputValue(), '2')
  await page.getByLabel('Якість відео').selectOption('balance')
  await custom.click()
  assert.equal(await mafia.inputValue(), '1')
  assert.equal(await doctor.inputValue(), '1')
  assert.equal(await page.getByLabel('Кількість місць').inputValue(), '11')
  assert.equal(await page.getByLabel('Промова, секунд').inputValue(), '50')
  assert.equal(await page.getByLabel('Якість відео').inputValue(), 'balance')
  await mafia.fill('0')
  await page.getByText('Міська', { exact: true }).click()
  await custom.click()
  assert.equal(await mafia.inputValue(), '0')
  assert.deepEqual(errors, [])
  console.log('Verified custom formats, tunnel guide, delayed DNS and external issue tracker')
} finally {
  await browser.close()
}
