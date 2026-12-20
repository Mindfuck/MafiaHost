import { version } from '../package.json'

export const defaultRepo = 'Mindfuck/MafiaHost'
export const maxPhotos = 3
export const jpegPrefix = 'data:image/jpeg;base64,'
export const maxEncoded = 360000
export type ReportTarget = { repo: string; enabled: boolean }
export type ReportConfig = ReportTarget & { managed: boolean }
export type ReportResult = { number: number; url: string; missing: number[] }

// Only these fixed events can be included in diagnostics. No console output,
// arbitrary error messages, identity, URLs, room IDs, or game state.
export const eventCodes = [
  'page.open',
  'page.visible',
  'page.hidden',
  'network.online',
  'network.offline',
  'socket.connected',
  'socket.disconnected',
  'socket.error',
  'seat.joined',
  'camera.ready',
  'camera.off',
  'camera.denied',
  'camera.error',
  'mic.ready',
  'mic.off',
  'mic.denied',
  'mic.error',
  'media.connecting',
  'media.connected',
  'media.signal',
  'media.ice.failed',
  'media.disconnected',
  'media.retry',
  'video.publish.error',
  'audio.publish.error',
  'subscription.error',
  'playback.blocked',
  'video.received',
  'video.unconfirmed',
  'client.error',
  'client.rejection',
] as const
export const clients = ['Firefox', 'Edge', 'Chrome', 'Safari', 'Other'] as const
export type EventCode = (typeof eventCodes)[number]
export type Diagnostics = {
  client: (typeof clients)[number]
  major: number
  events: { seconds: number; code: EventCode }[]
}
export type Report = { title: string; description: string; images: string[]; diagnostics?: Diagnostics }
export function formatLog(d: Diagnostics) {
  return [
    d.client + (d.major ? ' ' + d.major : ''),
    ...d.events.map((e) => '+' + e.seconds + 's  ' + e.code),
  ].join('\n')
}
export function privateText(text: string) {
  return /(?:\/(?:host|broadcast|play)\/[\da-f]{12}|github_pat_|gh[pousr]_|\bBearer\s+|(?:access_token|password|token)\s*[:=]|[a-z\d_-]{32,})/i.test(
    text,
  )
}
export function issueText(report: Report, role: 'host' | 'play', attached = true) {
  const content = report.description
    .trim()
    .split(/\r?\n/)
    .map((line) => '    ' + line)
    .join('\n')
  const body = [
    'MafiaHost v' + version + ' · ' + (role === 'host' ? 'Ведучий' : 'Гравець'),
    '### Опис',
    content,
    report.diagnostics
      ? '### Діагностика вкладки\n\n' +
        formatLog(report.diagnostics)
          .split('\n')
          .map((line) => '    ' + line)
          .join('\n')
      : '',
    attached && report.images.length
      ? 'Зображення у вкладці **Artifacts**. Для перегляду відкрийте вкладення й натисніть **Preview**.'
      : '',
  ]
    .filter(Boolean)
    .join('\n\n')
  return {
    title:
      '[MafiaHost] ' +
      report.title
        .trim()
        .replace(/[\r\n]+/g, ' ')
        .replaceAll('@', '＠'),
    body,
  }
}
