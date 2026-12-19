import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

test('local mode overrides the public origin and never launches a bundled tunnel', async (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'mafiahost-'))
  const cwd = process.cwd()
  t.after(() => {
    process.chdir(cwd)
    rmSync(dir, { recursive: true, force: true })
  })
  process.chdir(dir)
  mkdirSync('bin')
  writeFileSync('bin/cloudflared', '')
  process.env.LOCAL_ONLY = '1'
  process.env.DATA_DIR = join(dir, 'data')
  process.env.PUBLIC_URL = 'https://example.invalid'
  const config = await import('../server/config')
  assert.equal(config.hasTunnel, false)
  assert.equal(config.publicUrl, '')
  config.networkSchema.parse({ ...config.blank, turn: 'turn:example.invalid:3478' })
  config.openTunnel(3000, true)
  assert.equal(config.publicUrl, '')
})
