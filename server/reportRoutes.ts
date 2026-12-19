import type { FastifyInstance, FastifyRequest } from 'fastify'
import { defaultRepo, type ReportConfig } from '../shared/reports'
import {
  checkTarget,
  publishReport,
  reportLimit,
  reportSchema,
  reportSettings,
  ReportError,
} from './reports'
import { read, save, secret } from './config'

type Access = { room: string; seat: number }
export function registerReports(
  app: FastifyInstance,
  notify: () => void,
  request: typeof fetch = fetch,
) {
  const managed = !!process.env.MAFIA_REPORT_TOKEN
  const env = {
    repo: process.env.MAFIA_REPORT_REPO || defaultRepo,
    token: process.env.MAFIA_REPORT_TOKEN,
  }
  const fromDisk = reportSettings.safeParse(managed ? env : read('reports', null))
  let settings = fromDisk.data
  const config = (): ReportConfig => ({
    repo: settings?.repo || defaultRepo,
    enabled: !!settings,
    managed,
  })
  const access = new Map<string, Access>()
  const guard = reportLimit()
  const session = (req: FastifyRequest) => {
    const key = req.headers['x-mafia-report']
    return typeof key === 'string' ? access.get(key) : undefined
  }
  // Only the local setup wizard may modify this integration. Never send
  // a stored GitHub credential back to the wizard or to room sockets.
  app.post('/api/reports/config', { bodyLimit: 2048 }, async (req, reply) => {
    if (managed) return reply.code(409).send({ error: 'Налаштування задано на сервері.' })
    const next = reportSettings.safeParse(req.body)
    if (!next.success && req.body !== 'disable')
      return reply.code(400).send({ error: 'Перевірте поле власник/репозиторій і ключ GitHub.' })
    try {
      if (next.success) await checkTarget(next.data, request)
      save('reports', next.data ?? null)
      settings = next.data
      notify()
      return config()
    } catch (e) {
      return reply
        .code(400)
        .send({ error: e instanceof ReportError ? e.message : 'Не вдалося зберегти ключ.' })
    }
  })
  app.post(
    '/api/report',
    {
      bodyLimit: 1150000,
      onRequest: async (req, reply) => {
        if (!session(req)) return reply.code(403).send({ error: 'Повторно приєднайтеся до столу.' })
      },
    },
    async (req, reply) => {
      const who = session(req)
      if (!who) return reply.code(403).send({ error: 'Сесію завершено.' })
      if (!settings) return reply.code(409).send({ error: 'Надсилання через сервер вимкнено.' })
      const report = reportSchema.safeParse(req.body)
      if (!report.success)
        return reply
          .code(400)
          .send({ error: 'Перевірте опис і вкладення. Видаліть секретні посилання та ключі.' })
      if (report.data.repo !== settings.repo)
        return reply.code(409).send({ error: 'Репозиторій змінився. Перевірте налаштування.' })
      const done = guard(who.room + '/' + who.seat)
      if (!done) return reply.code(429).send({ error: 'Ліміт репортів. Зачекайте щонайменше хвилину.' })
      try {
        return await publishReport(settings, who.seat === 0 ? 'host' : 'play', report.data, request)
      } catch (e) {
        return reply
          .code(502)
          .send({ error: e instanceof ReportError ? e.message : 'Не вдалося відправити репорт.' })
      } finally {
        done()
      }
    },
  )
  return {
    config,
    grant(room: string, seat: number) {
      if (seat < 0) return
      const key = secret()
      access.set(key, { room, seat })
      return key
    },
    revoke(key?: string) {
      if (key) access.delete(key)
    },
  }
}
