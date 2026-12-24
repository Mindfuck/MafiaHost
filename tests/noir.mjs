import assert from 'node:assert/strict'
import { chromium } from '@playwright/test'
const b = await chromium.launch({ executablePath: process.env.CHROME })
const p = await b.newPage({ viewport: { width: 1440, height: 855 } })
const errors = []
p.on('pageerror', (e) => {
  console.error(e.message)
  errors.push(e.message)
})
const shot = async (name) => {
  if (process.env.SHOTS) await p.screenshot({ path: process.env.SHOTS + '/noir-' + name + '.png' })
}
try {
  await p.goto(
    process.env.PREVIEW || (process.env.BASE_URL || 'http://127.0.0.1:3000') + '/setup?preview=noir',
  )
  await p.locator('.tile .sitter').first().waitFor()
  await p.evaluate(() => document.fonts.ready)
  await p.waitForTimeout(1300)
  await shot('night')
  await p.locator('[data-seat="1"]').hover()
  await p.locator('[data-tilt]').waitFor()
  await p.getByTitle('Увімкнути день').click()
  await p.waitForTimeout(1900)
  await shot('day')
  const button = (n) => p.getByRole('button', { name: n, exact: true })
  for (const [label, effect] of [
    ['Постріл', 'shot'],
    ['Чари', 'charm'],
    ['Порятунок', 'shield'],
    ['Лезо', 'blade'],
    ['Шериф', 'sheriff'],
    ['Дон', 'don'],
    ['Лікування', 'heal'],
    ['Пошук маніяка', 'search'],
    ['Вигнання', 'seal'],
  ]) {
    await button(label).click()
    await p.locator('[data-seat="6"] canvas[data-effect="' + effect + '"]').waitFor({ timeout: 5200 })
    if (process.env.SHOTS) {
      await p.waitForTimeout(720)
      await shot(effect)
    }
  }
  await p.locator('canvas').waitFor({ state: 'detached' })
  await p.locator('[data-seat="5"]').click()
  await button('Пошук маніяка').click()
  await p.locator('[data-seat="5"] canvas[data-effect="search"]').waitFor()
  assert.equal(await p.locator('.check-reveal').count(), 0)
  await p.locator('.check-reveal[data-role=maniac] .art').waitFor()
  assert.equal(await p.locator('canvas').count(), 0)
  assert.equal(await p.locator('.check-reveal strong').textContent(), 'Маніяк')
  await p.locator('[data-seat="6"]').click()
  await button('Пошук маніяка').click()
  await p.locator('.check-reveal .unknown-card').waitFor()
  assert.equal(await p.locator('.check-reveal strong').textContent(), 'Не маніяк')
  await p.getByTitle('Скинути').click()
  await p.setViewportSize({ width: 390, height: 815 })
  await p.waitForTimeout(1050)
  await shot('phone')
  await p.getByTitle('Спрощена графіка').click()
  await button('Чари').click()
  assert.equal(await p.locator('canvas').count(), 0)
  await p.getByTitle('Спрощена графіка').click()
  await p.emulateMedia({ reducedMotion: 'reduce' })
  await p.locator('[data-lite]').waitFor()
  await button('Лезо').click()
  assert.equal(await p.locator('canvas').count(), 0)
  assert.deepEqual(errors, [])
  console.log('Noir table, all cue types, desktop tilt, graphics limits and reduced motion OK')
} finally {
  await b.close()
}
