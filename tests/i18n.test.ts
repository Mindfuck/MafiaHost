import assert from 'node:assert/strict'
import test from 'node:test'
import { readFileSync, readdirSync } from 'node:fs'
import ts from 'typescript'
import { englishMessage } from '../client/src/i18n'
import english from '../client/src/en.json'
import { preset } from '../shared/model'

test('new tables use original Mafia artwork and widescreen cards', () => {
  assert.equal(preset().theme, 'noir')
  assert.equal(preset().cardLayout, 'wide')
})

test('all application strings have an English translation', () => {
  const missing = new Set<string>()
  for (const dir of ['server', 'shared', 'client/src']) {
    for (const name of readdirSync(dir).filter(
      (x) => /\.(tsx?|json)$/.test(x) && x !== 'en.json' && x !== 'i18n.ts',
    )) {
      const path = dir + '/' + name
      const file = ts.createSourceFile(path, readFileSync(path, 'utf8'), ts.ScriptTarget.Latest)
      function visit(n: ts.Node) {
        if (ts.isStringLiteral(n) || ts.isJsxText(n)) {
          const key = n.text.trim().replace(/\s+/g, ' ')
          if (
            /[а-яіїєґ]/i.test(key) &&
            key !== 'Українська' &&
            key !== 'Мова / Language' &&
            !Object.hasOwn(english, key)
          )
            missing.add(key)
        }
        ts.forEachChild(n, visit)
      }
      visit(file)
    }
  }
  assert.deepEqual([...missing], [])
  for (const value of Object.values(english)) assert.ok(value.trim() && !/[а-яіїєґ]/i.test(value), value)
})

test('translated game history preserves names and interpolated results', () => {
  assert.equal(englishMessage('№3 · Лікар — Засуджено'), '№3 · Лікар — Convicted')
  assert.equal(englishMessage('Вибуває №3 · Шериф'), 'Eliminated #3 · Шериф')
  assert.equal(englishMessage('MVP · №4 · Мирний · 5 з 6'), 'MVP · №4 · Мирний · 5 of 6')
  assert.equal(englishMessage('Ніч 2 · №7 — не маніяк'), 'Night 2 · №7 — Not the Serial Killer')
  assert.equal(englishMessage('Промова гравця №10'), 'Speech by player #10')
  assert.equal(englishMessage('Роль №4 · Лікар (чернетка)'), 'Role #4 · Doctor (draft)')
})
