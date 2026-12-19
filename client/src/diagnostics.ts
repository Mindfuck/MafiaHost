import type { Diagnostics, EventCode } from '../../shared/reports'
const events: Diagnostics['events'] = []
export function clearDiagnostics() {
  events.length = 0
}
export function note(code: EventCode) {
  events.push({ seconds: Math.floor(performance.now() / 1000), code })
  if (events.length > 32) events.shift()
}
note('page.open')
document.addEventListener('visibilitychange', () =>
  note(document.hidden ? 'page.hidden' : 'page.visible'),
)
window.addEventListener('offline', () => note('network.offline'))
window.addEventListener('online', () => note('network.online'))
window.addEventListener('error', () => note('client.error'))
window.addEventListener('unhandledrejection', () => note('client.rejection'))

export function snapshot(): Diagnostics {
  const ua = navigator.userAgent
  const engines = [
    ['Edge', /(?:Edg|EdgiOS|EdgA)\/(\d+)/],
    ['Firefox', /(?:Firefox|FxiOS)\/(\d+)/],
    ['Chrome', /(?:Chrome|CriOS)\/(\d+)/],
    ['Safari', /Version\/(\d+).*Safari/],
  ] as const
  for (const [client, pattern] of engines) {
    const match = ua.match(pattern)
    if (match) return { client, major: +match[1], events: [...events] }
  }
  return { client: 'Other', major: 0, events: [...events] }
}
