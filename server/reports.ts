import { z } from 'zod'
import {
  clients,
  eventCodes,
  issueText,
  jpegPrefix,
  maxEncoded,
  maxPhotos,
  privateText,
  type Report,
  type ReportResult,
} from '../shared/reports'

export const repository = z.string().regex(/^[a-z\d][a-z\d-]{0,38}\/[a-z\d_-][a-z\d_.-]{0,99}$/i)
export const reportSettings = z
  .object({
    repo: repository,
    token: z
      .string()
      .trim()
      .min(16)
      .max(512)
      .regex(/^[a-zA-Z0-9_-]+$/),
  })
  .strict()
export const reportSchema = z
  .object({
    repo: repository,
    title: z
      .string()
      .trim()
      .min(3)
      .max(120)
      .refine((v) => !privateText(v)),
    description: z
      .string()
      .trim()
      .min(5)
      .max(4000)
      .refine((v) => !privateText(v)),
    images: z
      .array(
        z
          .string()
          .max(maxEncoded)
          .refine((value) => {
            if (!value.startsWith(jpegPrefix) || value.length > maxEncoded) return false
            const data = value.slice(jpegPrefix.length)
            if (!/^[a-zA-Z0-9+/]+={0,2}$/.test(data)) return false
            const bytes = Buffer.from(data, 'base64')
            return (
              bytes.length >= 32 &&
              bytes.toString('base64') === data &&
              bytes.readUIntBE(0, 3) === 0xffd8ff &&
              bytes.readUInt16BE(bytes.length - 2) === 0xffd9
            )
          }),
      )
      .max(maxPhotos),
    diagnostics: z
      .object({
        client: z.enum(clients),
        major: z.int().min(0).max(9999),
        events: z
          .array(z.object({ seconds: z.int().min(0).max(31536000), code: z.enum(eventCodes) }).strict())
          .max(32),
      })
      .strict()
      .optional(),
  })
  .strict()
export class ReportError extends Error {}
type Settings = z.infer<typeof reportSettings>
type Request = typeof fetch
async function github({ repo, token }: Settings, path: string, payload: unknown, request: Request) {
  const url = 'https://api.github.com/repos/' + repo + path
  try {
    const response = await request(url, {
      method: payload ? 'POST' : 'GET',
      headers: {
        Authorization: 'Bearer ' + token,
        Accept: 'application/vnd.github+json',
        'Content-Type': 'application/json',
        'User-Agent': 'MafiaHost-Reports',
        'X-GitHub-Api-Version': '2026-03-10',
      },
      redirect: 'error',
      signal: AbortSignal.timeout(15000),
      body: payload ? JSON.stringify(payload) : undefined,
    })
    if (response.ok) return await response.json()
    if (response.status === 401 || response.status === 403)
      throw new ReportError('GitHub відхилив доступ. Перевірте ключ і дозвіл Issues на запис.')
    if (response.status === 404 || response.status === 410)
      throw new ReportError('Репозиторій недоступний або Issues вимкнено.')
    if (response.status === 429) throw new ReportError('Вичерпано ліміт GitHub. Спробуйте пізніше.')
    throw new ReportError('GitHub не прийняв запит. Перевірте налаштування репортів.')
  } catch (e) {
    if (e instanceof ReportError) throw e
    throw new ReportError('Немає відповіді від GitHub. Перевірте Issues перед повторною спробою.')
  }
}
export async function checkTarget(settings: Settings, request: Request = fetch) {
  const repo = await github(settings, '', undefined, request)
  if (!repo.has_issues || repo.archived)
    throw new ReportError('Для репозиторію не можна створювати Issues.')
}
export async function publishReport(
  settings: Settings,
  role: 'host' | 'play',
  report: Report,
  request: Request = fetch,
): Promise<ReportResult> {
  const result = await github(settings, '/issues', issueText(report, role), request)
  const number = result?.number
  if (!Number.isSafeInteger(number) || number < 1)
    throw new ReportError('Невідома відповідь GitHub. Перевірте список Issues.')
  const missing: number[] = []
  // GitHub issue artifacts require only Issues write. The HTML template is
  // constant apart from a validated JPEG data URL. No script or external URL.
  for (const [i, image] of report.images.entries()) {
    try {
      await github(
        settings,
        '/issues/' + number + '/artifacts',
        {
          type: 'embedded_html',
          name: 'Знімок ' + (i + 1),
          body:
            '<!doctype html><html><head><meta charset="utf-8"><title>MafiaHost</title></head><body style="margin:0"><img style="max-width:100%;height:auto" alt="Знімок" src="' +
            image +
            '"></body></html>',
        },
        request,
      )
    } catch {
      missing.push(i + 1)
    }
  }
  return { number, url: 'https://github.com/' + settings.repo + '/issues/' + number, missing }
}

// Reconnecting or opening another tab must not reset the limit for a seat.
export function reportLimit() {
  const recent = new Map<string, number>()
  const active = new Set<string>()
  let times: number[] = []
  return (key: string, now = Date.now()) => {
    for (const [id, time] of recent) if (time <= now - 60000) recent.delete(id)
    times = times.filter((time) => time > now - 600000)
    if (active.has(key) || active.size >= 3 || recent.has(key) || times.length >= 12) return
    times.push(now)
    active.add(key)
    recent.set(key, now)
    return () => active.delete(key)
  }
}
