import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { randomUUID } from 'node:crypto'
import Fastify from 'fastify'
import { reportLimit, reportSchema, reportSettings, publishReport } from '../server/reports'
import { defaultRepo, jpegPrefix, issueText, type Report } from '../shared/reports'

const jpeg = jpegPrefix + Buffer.from([255, 216, 255, ...Array(40).fill(0), 255, 217]).toString('base64')
const base = {
  repo: defaultRepo,
  title: 'Камера зависла',
  description: 'Зупинилось відео після зміни камери.',
  images: [],
}
const log = {
  client: 'Firefox' as const,
  major: 140,
  events: [{ seconds: 3, code: 'camera.ready' as const }],
}

test('report data is bounded and diagnostics only accept predefined events', () => {
  assert.ok(reportSchema.safeParse({ ...base, diagnostics: log, images: [jpeg] }).success)
  for (const more of [
    { images: [jpeg, jpeg, jpeg, jpeg] },
    { images: ['data:image/svg+xml;base64,AAA'] },
    { images: [jpegPrefix + 'YWJj'] },
    { title: 'token=hidden' },
    { description: '/host/0123456789ab#private' },
    { description: '/play/0123456789ab' },
    { diagnostics: { ...log, events: [{ seconds: 3, code: 'free text' }] } },
    { diagnostics: { ...log, session: 'unknown' } },
    { diagnostics: { ...log, events: Array(33).fill(log.events[0]) } },
    { url: 'https://example.org' },
    { role: 'host' },
  ])
    assert.equal(reportSchema.safeParse({ ...base, ...more }).success, false)
  assert.equal(reportSettings.safeParse({ repo: '../../other', token: randomUUID() }).success, false)
  assert.ok(!issueText(base, 'host').body.includes('Firefox'))
  assert.ok(issueText({ ...base, diagnostics: log }, 'host').body.includes('+3s  camera.ready'))
})
test('an attachment failure preserves the created issue and identifies the missing picture', async () => {
  const calls: string[] = []
  const images: Report = { ...base, images: [jpeg, jpeg] }
  const response = await publishReport(
    { repo: defaultRepo, token: randomUUID() },
    'play',
    images,
    async (url) => {
      calls.push(String(url))
      if (calls.length === 1) return Response.json({ number: 42 })
      return calls.length === 2 ? new Response(null, { status: 403 }) : Response.json({ id: 123 })
    },
  )
  assert.deepEqual(response, {
    number: 42,
    url: 'https://github.com/' + defaultRepo + '/issues/42',
    missing: [1],
  })
  assert.deepEqual(
    calls.map((x) => x.split('/issues')[1]),
    ['', '/42/artifacts', '/42/artifacts'],
  )
})
test('report limits apply to a seat across reconnects and to the entire host', () => {
  const limit = reportLimit()
  for (let i = 0; i < 12; i++) {
    const end = limit('room/' + i, 0)
    assert.ok(end)
    end()
    assert.equal(limit('room/' + i, 5000), undefined)
  }
  assert.equal(limit('another/1', 10000), undefined)
  assert.ok(limit('another/1', 600001))
})
test('GitHub key stays server-side and reports require a live host or player key', async (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'mafia-report-'))
  process.env.DATA_DIR = dir
  delete process.env.MAFIA_REPORT_TOKEN
  const { registerReports } = await import('../server/reportRoutes')
  const app = Fastify()
  t.after(async () => {
    await app.close()
    rmSync(dir, { recursive: true, force: true })
  })
  const secret = randomUUID()
  const calls: { path: string; data: any }[] = []
  const reports = registerReports(
    app,
    () => {},
    async (url, options) => {
      assert.ok(new Headers(options?.headers).get('authorization') === 'Bearer ' + secret)
      const path = String(url).split(defaultRepo).at(-1)!
      const data = options?.body && JSON.parse(String(options.body))
      calls.push({ path, data })
      return Response.json(path === '' ? { has_issues: true } : { number: 46 })
    },
  )
  const grant = reports.grant('local', 1)!
  const send = (key: string, payload: unknown) =>
    app.inject({
      method: 'POST',
      url: '/api/report',
      payload: JSON.stringify(payload),
      headers: { 'x-mafia-report': key, 'content-type': 'application/json' },
    })
  assert.equal(reports.grant('local', -1), undefined)
  assert.equal((await send(grant, base)).statusCode, 409)
  const setup = await app.inject({
    method: 'POST',
    url: '/api/reports/config',
    payload: { repo: defaultRepo, token: secret },
  })
  assert.equal(setup.statusCode, 200)
  assert.equal(setup.body.includes(secret), false)
  assert.equal(JSON.stringify(reports.config()).includes(secret), false)
  assert.equal((await send('wrong', base)).statusCode, 403)
  assert.equal((await send(grant, { ...base, repo: 'other/other' })).statusCode, 409)
  const response = await send(grant, { ...base, images: [jpeg] })
  assert.equal(response.statusCode, 200)
  assert.equal(response.body.includes(secret), false)
  assert.equal((await send(grant, base)).statusCode, 429)
  reports.revoke(grant)
  assert.equal((await send(grant, base)).statusCode, 403)
  const host = reports.grant('local', 0)!
  assert.equal((await send(host, { ...base, diagnostics: log })).statusCode, 200)
  assert.deepEqual(
    calls.map((x) => x.path),
    ['', '/issues', '/issues/46/artifacts', '/issues'],
  )
  assert.match(calls[1].data.body, /Гравець/)
  assert.doesNotMatch(calls[1].data.body, /Діагностика/)
  assert.ok(calls[2].data.body.includes(jpeg))
  assert.equal(calls[2].data.type, 'embedded_html')
  assert.match(calls[3].data.body, /Ведучий/)
  assert.match(calls[3].data.body, /camera.ready/)
  assert.ok(!JSON.stringify(calls).includes(secret))
})
