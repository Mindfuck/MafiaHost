import { useEffect, useState } from 'react'
import { Check, Copy, Globe, QrCode, Undo2 } from 'lucide-react'
import { QRCodeSVG } from 'qrcode.react'
import { api } from './setupApi'

type Access = {
  available: boolean
  enabled: boolean
  claimed: boolean
  online: boolean
  url?: string
}

export function HostAccess({
  id,
  onReturn,
  displaced = false,
}: {
  id: string
  onReturn?: () => void
  displaced?: boolean
}) {
  const [access, setAccess] = useState<Access>()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [offline, setOffline] = useState(false)
  const [qr, showQR] = useState(false)
  const [copied, setCopied] = useState(false)
  // The local wizard may stay open while another device takes or leaves the desk.
  useEffect(() => {
    if (busy) return
    let active = true
    let timer: number
    async function refresh() {
      try {
        const next: Access = await api('host-access', { id, action: 'status' })
        if (!active) return
        setAccess(next)
        setOffline(false)
      } catch {
        if (active) setOffline(true)
      }
      if (active) timer = window.setTimeout(refresh, 5000)
    }
    void refresh()
    return () => {
      active = false
      clearTimeout(timer)
    }
  }, [id, busy])
  useEffect(() => {
    showQR(false)
    setCopied(false)
  }, [access?.url])

  async function update(action: 'invite' | 'revoke') {
    const reclaim = action === 'revoke' && access?.claimed
    if (
      action === 'revoke' &&
      !confirm('Відкликати посилання? Запрошений ведучий втратить доступ до цієї кімнати.')
    )
      return
    setBusy(true)
    setError('')
    try {
      setAccess(await api('host-access', { id, action }))
      if (reclaim) onReturn?.()
    } catch (e) {
      setError((e as Error).message)
    } finally {
      setBusy(false)
    }
  }
  const url = access?.url
  async function copy() {
    if (!url) return
    try {
      await navigator.clipboard.writeText(url)
      setCopied(true)
      setTimeout(() => setCopied(false), 2000)
    } catch {
      window.prompt('Скопіюйте приватне посилання для ведучого', url)
    }
  }
  return (
    <section className="host-access" aria-label="Віддалений пульт">
      <strong>
        <Globe />
        Віддалений пульт
      </strong>
      {access && (
        <>
          <small role="status">
            {access.claimed
              ? access.online
                ? 'Запрошений ведучий керує грою.'
                : 'Ведучий офлайн. Доступ для повторного входу збережено.'
              : displaced
                ? 'Пульт знову доступний на цьому комп’ютері.'
                : access.available
                  ? 'Керування перейде, коли ведучий відкриє посилання. Ваш пульт відключиться, гра продовжиться.'
                  : 'Для передачі пульта потрібна публічна HTTPS-адреса гри.'}
          </small>
          {url && (
            <small>
              Лише для довіреної людини. За посиланням видно всі ролі й можна керувати партією до
              відкликання доступу.
            </small>
          )}
          <div className="access-actions">
            {displaced && !access.claimed && <button onClick={onReturn}>Відкрити мій пульт</button>}
            {!displaced && access.available && !access.enabled && (
              <button disabled={busy} onClick={() => void update('invite')}>
                Створити приватне посилання
              </button>
            )}
            {url && (
              <>
                <button onClick={() => void copy()} disabled={busy}>
                  {copied ? <Check /> : <Copy />}
                  {copied ? 'Скопійовано' : 'Копіювати посилання'}
                </button>
                <button
                  title="QR-код віддаленого пульта"
                  aria-expanded={qr}
                  disabled={busy}
                  onClick={() => showQR(!qr)}
                >
                  <QrCode />
                </button>
              </>
            )}
            {access.enabled && (
              <button disabled={busy} onClick={() => void update('revoke')}>
                <Undo2 />
                {access.claimed ? 'Повернути пульт собі' : 'Відкликати посилання'}
              </button>
            )}
          </div>
          {url && qr && (
            <div className="room-qr">
              <QRCodeSVG
                value={url}
                marginSize={4}
                size={448}
                level="M"
                title="Приватний QR-код ведучого"
              />
              <small>Не показуйте код у трансляції або гравцям.</small>
            </div>
          )}
        </>
      )}
      {offline && <small role="alert">Не вдалося перевірити доступ. Повторюємо спробу…</small>}
      {error && <small role="alert">{error}</small>}
    </section>
  )
}
